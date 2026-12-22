/**
 * Supabase backend. Same functions as the local backend, backed by Postgres,
 * Supabase Auth and Storage. Who may read or change what is decided by the
 * database (row-level security and triggers in supabase/migrations), not
 * here: this file only shapes data for the pages.
 */
import type { PostgrestError, User as AuthUser } from "@supabase/supabase-js";
import { checkListing } from "./check";
import { PRIVACY_VERSION, TAKEN_DOWN_NOTE } from "./constants";
import {
  AccountExists, type Backend, MODERATION_DOWN, NEEDS_PHOTO_FIX, emit, emptyListingCounts, isPastEvent, NeedsEmailConfirmation, PhotoImportUnavailable, StoreError, type TestAccount,
  TRIP_MAX_ITEMS, validateHomeSection, validateSignUp, validateTrip, validateTripItem, RESET_LINK_INVALID, validateNewPassword, validateResetEmail,
} from "./store-core";
import { eventEndMs } from "./format";
import { PHOTO_BUCKET, recoveryLink, supabase } from "./supabase";
import type {
  AdminBooking, AdminStats, AdminUser, Booking, DeviceKind, HomeSection, Listing, ListingEventKind, ListingType, OperatorProfile, ModerationResult, Role,
  ScrapeRun, ScrapeRunStatus, ScrapeSource, Trip, TripItem, User,
} from "./types";

const sb = () => {
  if (!supabase) throw new StoreError("The app isn't connected to its database.");
  return supabase;
};

/* ── Row shapes ───────────────────────────────────────────────────────────── */
interface ProfileRow {
  id: string;
  name: string;
  email: string | null;
  role: string;
  consent_at: string | null;
  consent_version: string | null;
  created_at: string;
  /** Added in 0005_admin.sql. */
  suspended?: boolean;
}
interface OperatorRow {
  user_id: string;
  business: string;
  kinds: string[];
  phone: string;
  whatsapp: string | null;
  merchant_code: string | null;
  since: string;
}
type DbStatus = "draft" | "needs_fixes" | "pending_review" | "live" | "removed" | "needs_photo";
interface ListingRow {
  id: string;
  type: ListingType;
  category: string;
  title: string;
  description: string;
  image: string | null;
  image_small: string | null;
  photo_credit: Listing["photoCredit"];
  lat: number | null;
  lng: number | null;
  address: string | null;
  starts_at: string | null;
  /** From 0005; missing before it's run. */
  ends_at?: string | null;
  price: number | null;
  /** capacity, stock, delivery, pickup and the booking link: signed in only (0015). */
  capacity?: number | null;
  hours: string | null;
  price_range: string | null;
  stock?: number | null;
  delivery?: boolean;
  pickup?: boolean;
  source: Listing["source"];
  source_name: string | null;
  source_url: string | null;
  /** Added in 0008_booking_links.sql; missing before it's run. */
  booking_url?: string | null;
  booking_note?: string | null;
  status: DbStatus;
  /**
   * Internal columns (0015): only owners (check_result) and admins (all three)
   * get them, through listing_internals(). Undefined when not loaded.
   * 0011: the status a listing had when it was taken down, so restoring puts it back there.
   */
  status_before_removal?: DbStatus | null;
  check_result?: { pass?: boolean; fixes?: string[]; flags?: string[] } | null;
  /** Added in 0004_review_queue.sql. */
  image_candidate?: { url: string; owner: string } | null;
  /** Signed in only (0015); missing for signed-out visitors. */
  operator_id?: string | null;
  operator_name: string | null;
  operator_whatsapp?: string | null;
  operator_merchant_code?: string | null;
  created_at: string;
  updated_at?: string;
}
interface BookingRow {
  id: string;
  code: string;
  listing_id: string | null;
  user_id: string;
  title: string;
  type: ListingType;
  name: string;
  qty: number;
  day: string | null;
  fulfilment: "delivery" | "pickup" | null;
  note: string;
  total: number | null;
  created_at: string;
  /** Added in 0005_admin.sql. */
  cancelled_at?: string | null;
}

/* ── Errors people can act on ─────────────────────────────────────────────── */
const OFFLINE = "We couldn't reach Epiphany. Check your connection and try again.";

function dbError(e: PostgrestError | { message?: string; code?: string } | null, fallback = "That didn't work. Try again."): StoreError {
  const msg = e?.message ?? "";
  if (/failed to fetch|network|load failed/i.test(msg)) return new StoreError(OFFLINE);
  if (e?.code === "PGRST301" || /jwt expired/i.test(msg)) return new StoreError("Your session ended. Sign in again to continue.");
  if (/row-level security/i.test(msg)) return new StoreError("You don't have permission to do that. Sign in again and retry.");
  // Messages raised by our own triggers are written for people; pass them on.
  if ((e?.code === "42501" || e?.code === "23514" || e?.code === "P0001") && msg && !/violates|relation|column/i.test(msg)) {
    return new StoreError(msg);
  }
  if (e?.code === "23514" || e?.code === "22P02" || e?.code === "23502") return new StoreError("Some details aren't valid. Check the form and try again.");
  return new StoreError(fallback);
}

function authError(e: { message?: string; code?: string; status?: number }, fallback: string): StoreError {
  const code = e.code ?? "";
  const msg = e.message ?? "";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(msg)) {
    return new StoreError("That email and password don't match an account. Check them or create an account.");
  }
  if (code === "email_not_confirmed") return new StoreError("Confirm your email first: open the link we sent you, then sign in.");
  if (code === "user_already_exists" || code === "email_exists") return new StoreError("There's already an account with that email. Sign in instead.");
  if (code === "weak_password") return new StoreError("Choose a stronger password: at least 8 characters, not a common one.");
  if (code === "same_password") return new StoreError("That's your current password. Choose a new one.");
  if (code.startsWith("over_") || e.status === 429) return new StoreError("Too many tries. Wait a minute, then try again.");
  if (/failed to fetch|network/i.test(msg)) return new StoreError(OFFLINE);
  return new StoreError(fallback);
}

/* ── Reading whole tables ─────────────────────────────────────────────────── */
/** Supabase sends at most 1000 rows per request and doesn't say it stopped there. */
const PAGE = 1000;
interface PageResult { data: unknown[] | null; error: PostgrestError | null; count: number | null }

/**
 * Every row of a query, a page at a time. `page` must ask for count: "exact"
 * and end its order with a unique column, so rows never move between pages.
 * `key` drops a row that shows up twice because something was added meanwhile.
 */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<PageResult>, key: (r: T) => string): Promise<{ data: T[]; error: null } | { data: null; error: PostgrestError }> {
  const rows = new Map<string, T>();
  for (let from = 0; ; ) {
    const { data, error, count } = await page(from, from + PAGE - 1);
    // PGRST103: rows were deleted meanwhile, so this page is past the end.
    if (error && !(error.code === "PGRST103" && from > 0)) return { data: null, error };
    const got = (error ? [] : data ?? []) as T[];
    for (const r of got) rows.set(key(r), r);
    from += got.length;
    if (!got.length || (count === null ? got.length < PAGE : from >= count)) return { data: [...rows.values()], error: null };
  }
}
const byId = (r: { id: string }) => r.id;

/* ── Mapping ──────────────────────────────────────────────────────────────── */
const TAKEN_DOWN = TAKEN_DOWN_NOTE;

function toUser(p: ProfileRow, o: OperatorRow | null, auth: AuthUser | null): User {
  const email = p.email ?? auth?.email ?? "";
  return {
    id: p.id,
    name: p.name || email.split("@")[0] || "Epiphany user",
    email,
    pw: "",
    role: (p.role === "admin" ? "admin" : "user") as Role,
    operator: o
      ? { business: o.business, kinds: o.kinds as ListingType[], phone: o.phone, whatsapp: o.whatsapp, merchantCode: o.merchant_code, since: o.since }
      : null,
    consentAt: p.consent_at,
    consentVersion: p.consent_version,
    createdAt: p.created_at,
    isTest: email.endsWith("@test.invalid") || undefined,
    suspended: p.suspended || undefined,
  };
}

/**
 * `removedAs` decides how a taken-down listing looks: "live" in the admin
 * table (where removedIds() marks it), "rejected" with a note everywhere else.
 */
function toListing(r: ListingRow, removedAs: "live" | "rejected" = "rejected"): Listing {
  let status: Listing["status"] = r.status === "live" ? "live" : r.status === "pending_review" ? "pending" : r.status === "needs_photo" ? "needs_photo" : "rejected";
  let lastFixes = r.status === "live" ? null : r.check_result?.fixes ?? null;
  if (r.status === "removed") {
    status = removedAs;
    lastFixes = removedAs === "live" ? null : [TAKEN_DOWN];
  }
  return {
    id: r.id,
    type: r.type,
    category: r.category,
    title: r.title,
    description: r.description,
    image: r.image,
    imageSmall: r.image_small,
    location: r.address || r.lat != null ? { name: r.address ?? "", lat: r.lat, lng: r.lng } : null,
    price: r.price,
    date: r.starts_at,
    endsAt: r.ends_at ?? null,
    capacity: r.capacity,
    hours: r.hours,
    priceRange: r.price_range,
    stock: r.stock,
    delivery: r.delivery,
    pickup: r.pickup,
    operator: r.operator_name ? { name: r.operator_name, whatsapp: r.operator_whatsapp ?? null, merchantCode: r.operator_merchant_code ?? null } : null,
    ownerId: r.operator_id ?? null,
    source: r.source,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    // Undefined before 0008 is run, so saves don't send columns that don't exist.
    ...(r.booking_url !== undefined ? { bookingUrl: r.booking_url } : {}),
    ...(r.booking_note !== undefined ? { bookingNote: r.booking_note } : {}),
    photoCredit: r.photo_credit,
    // Undefined when not loaded (anyone but an admin), so a save leaves it as it is.
    ...(r.image_candidate !== undefined ? { imageCandidate: r.image_candidate } : {}),
    flags: r.status === "pending_review" ? r.check_result?.flags ?? null : null,
    status,
    lastFixes,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const int = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? null : Math.round(n));

function toRow(l: Listing): Partial<ListingRow> {
  const live = l.status === "live";
  return {
    id: l.id,
    type: l.type,
    category: l.category ?? "",
    title: l.title ?? "",
    description: l.description ?? "",
    image: l.image,
    image_small: l.imageSmall ?? null,
    photo_credit: l.photoCredit ?? null,
    lat: l.location?.lat ?? null,
    lng: l.location?.lng ?? null,
    address: l.location?.name?.trim() || null,
    starts_at: l.date || null,
    price: int(l.price),
    capacity: int(l.capacity),
    hours: l.hours ?? null,
    price_range: l.priceRange ?? null,
    stock: int(l.stock),
    delivery: !!l.delivery,
    pickup: !!l.pickup,
    source: l.source,
    source_name: l.sourceName ?? null,
    source_url: l.sourceUrl ?? null,
    status: live ? "live" : l.status === "pending" ? "pending_review" : l.status === "needs_photo" ? "needs_photo" : "needs_fixes",
    check_result: { pass: live || (l.status === "pending" && !l.lastFixes?.length), fixes: live ? [] : l.lastFixes ?? [], flags: l.flags ?? [] },
    operator_id: l.ownerId ?? null,
    operator_name: l.operator?.name ?? null,
    operator_whatsapp: l.operator?.whatsapp ?? null,
    operator_merchant_code: l.operator?.merchantCode ?? null,
    ...(l.createdAt ? { created_at: l.createdAt } : {}),
    // Needs 0005. Sent for events only (null clears an end date).
    ...(l.type === "event" && l.endsAt !== undefined ? { ends_at: l.endsAt || null } : {}),
    // Needs 0008. Only sent when the listing has (or had) a booking link or note.
    ...(l.bookingUrl !== undefined || l.bookingNote !== undefined
      ? { booking_url: l.bookingUrl?.trim() || null, booking_note: l.bookingNote?.trim() || null }
      : {}),
    // Only sent when set, so operator saves work before 0004 is run.
    ...(l.imageCandidate !== undefined ? { image_candidate: l.imageCandidate } : {}),
  };
}

function toBooking(r: BookingRow): Booking {
  return {
    id: r.id,
    code: r.code,
    userId: r.user_id,
    listingId: r.listing_id ?? "",
    title: r.title,
    type: r.type,
    name: r.name,
    qty: r.qty,
    day: r.day,
    fulfilment: r.fulfilment,
    note: r.note,
    total: r.total,
    at: r.created_at,
    cancelledAt: r.cancelled_at ?? null,
  };
}

/* ── Session ──────────────────────────────────────────────────────────────── */
let me: User | null = null;
let authUser: AuthUser | null = null;
/** Signed in by a password reset link and the new password isn't set yet. */
let recovering = recoveryLink.opened;

/**
 * The reset page's state: "ready" to take a new password (a recovery session
 * is in place), "invalid" when the link failed, "none" when opened without one.
 */
export function passwordRecovery(): { state: "ready" | "invalid" | "none" } {
  if (recoveryLink.error) return { state: "invalid" };
  if (recovering) return { state: me || authUser ? "ready" : "invalid" };
  return { state: "none" };
}

/** Set before a Google redirect; consent is saved once the person is back. */
const PENDING_CONSENT = "ep_pending_consent";

async function readAccount(u: AuthUser) {
  const [p, o] = await Promise.all([
    sb().from("profiles").select("*").eq("id", u.id).maybeSingle<ProfileRow>(),
    sb().from("operators").select("user_id,business,kinds,phone,whatsapp,merchant_code,since").eq("user_id", u.id).maybeSingle<OperatorRow>(),
  ]);
  if (p.error) throw dbError(p.error, "We couldn't load your account. Try again.");
  if (o.error) throw dbError(o.error, "We couldn't load your account. Try again.");
  const profile: ProfileRow = p.data ?? {
    id: u.id, name: String(u.user_metadata?.name ?? u.user_metadata?.full_name ?? ""), email: u.email ?? null,
    role: "user", consent_at: null, consent_version: null, created_at: u.created_at,
  };
  return { profile, hasProfile: !!p.data, operator: o.data ?? null };
}

async function loadUser(u: AuthUser | null): Promise<User | null> {
  authUser = u;
  if (!u) {
    me = null;
    emit();
    return null;
  }
  const { hasProfile, operator, ...read } = await readAccount(u);
  let profile = read.profile;
  const pending = localStorage.getItem(PENDING_CONSENT);
  if (pending && hasProfile && !profile.consent_at) {
    const upd = await sb()
      .from("profiles")
      .update({ consent_at: new Date().toISOString(), consent_version: pending })
      .eq("id", u.id)
      .select("*")
      .maybeSingle<ProfileRow>();
    if (!upd.error && upd.data) profile = upd.data;
  }
  if (pending) localStorage.removeItem(PENDING_CONSENT);
  me = toUser(profile, operator, u);
  emit();
  return me;
}

async function requireMe(): Promise<AuthUser> {
  if (authUser) return authUser;
  const { data } = await sb().auth.getUser();
  if (!data.user) throw new StoreError("Sign in again to continue.");
  return data.user;
}

async function passwordSignIn(email: string, password: string): Promise<User> {
  const { data, error } = await sb().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) throw authError(error ?? {}, "Sign in didn't work. Try again.");
  const u = await loadUser(data.user);
  if (!u) throw new StoreError("Sign in didn't work. Try again.");
  return u;
}

/** Where Supabase sends people back after Google or an email link. */
const returnUrl = () => `${window.location.origin}/login${window.location.search}`;

/** Google sign-in (shown only when VITE_SUPABASE_GOOGLE=1). Leaves the page. */
export async function signInWithGoogle(): Promise<void> {
  localStorage.setItem(PENDING_CONSENT, PRIVACY_VERSION);
  const { error } = await sb().auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnUrl() } });
  if (error) {
    localStorage.removeItem(PENDING_CONSENT);
    throw authError(error, "Google sign-in didn't start. Try again.");
  }
}

/* ── Photos ───────────────────────────────────────────────────────────────── */
let lastUpload: { dataUrl: string; url: string } | null = null;

/** Upload a resized photo (data URL from shrinkImage) and return its public URL. */
async function uploadPhoto(dataUrl: string, listingId: string): Promise<string> {
  if (lastUpload?.dataUrl === dataUrl) return lastUpload.url;
  const u = await requireMe();
  const blob = await (await fetch(dataUrl)).blob();
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  const path = `${u.id}/${listingId}-${Date.now()}.${ext}`;
  const { error } = await sb().storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: blob.type || "image/jpeg", cacheControl: "31536000", upsert: false });
  if (error) {
    throw new StoreError(/payload too large|exceeded/i.test(error.message) ? "That photo is too big. Try a smaller one." : "We couldn't upload the photo. Check your connection and try again.");
  }
  const url = sb().storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  lastUpload = { dataUrl, url };
  return url;
}

/* ── Admin helpers ────────────────────────────────────────────────────────── */
const NO_FUNCTION = "This action isn't set up on the server yet. Ask the developer to finish the admin setup.";

/** Call the "admin" Edge Function. The Supabase client sends the session JWT. */
async function adminFn<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().functions.invoke("admin", { body });
  if (!error) return data as T;
  const ctx = (error as { context?: Response }).context;
  if (ctx?.status === 401) {
    // The server no longer knows this sign-in: drop it here too, so the page sends them to sign in.
    await sb().auth.signOut({ scope: "local" }).catch(() => undefined);
    await loadUser(null);
    throw new StoreError("Your sign-in ended. Sign in again to continue.");
  }
  if (ctx && typeof ctx.json === "function") {
    // Our function explains its own errors, 404 included ("That account doesn't exist.").
    const msg = await ctx.json().then((j: { error?: string }) => j.error, () => null);
    if (msg) throw new StoreError(msg);
    if (ctx.status === 404) throw new StoreError(NO_FUNCTION);
  }
  if (/failed to send|fetch/i.test(error.message)) throw new StoreError(NO_FUNCTION);
  throw new StoreError("That didn't work on the server. Try again.");
}

interface FnUser {
  profile: ProfileRow;
  operator: OperatorRow | null;
  email: string;
  lastSignInAt: string | null;
  listings: number;
  bookings: number;
  /** Not sent by functions deployed before these were added. */
  cancelledBookings?: number;
  profileMissing?: boolean;
}

/** Without the Edge Function: build the list from tables admins can read (no sign-in times, and accounts without a profile can't be seen). */
async function usersFromTables(): Promise<AdminUser[]> {
  const [p, o, l, b] = await Promise.all([
    allRows<ProfileRow>((from, to) => sb().from("profiles").select("*", { count: "exact" }).order("id").range(from, to), byId),
    allRows<OperatorRow>((from, to) => sb().from("operators").select("*", { count: "exact" }).order("user_id").range(from, to), (r) => r.user_id),
    allRows<{ id: string; operator_id: string | null }>((from, to) => sb().from("listings").select("id, operator_id", { count: "exact" }).order("id").range(from, to), byId),
    allRows<{ id: string; user_id: string; cancelled_at: string | null }>((from, to) => sb().from("bookings").select("id, user_id, cancelled_at", { count: "exact" }).order("id").range(from, to), byId),
  ]);
  if (p.error || o.error || l.error || b.error) throw dbError(p.error ?? o.error ?? l.error ?? b.error, "We couldn't load accounts.");
  const tally = (ids: (string | null)[]) => {
    const m = new Map<string | null, number>();
    for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
    return (id: string) => m.get(id) ?? 0;
  };
  const ops = new Map(o.data.map((r) => [r.user_id, r]));
  const listings = tally(l.data.map((r) => r.operator_id));
  const bookings = tally(b.data.map((r) => r.user_id));
  const cancelled = tally(b.data.filter((r) => r.cancelled_at).map((r) => r.user_id));
  return p.data.map((r) => ({ ...toUser(r, ops.get(r.id) ?? null, null), listingCount: listings(r.id), bookingCount: bookings(r.id), cancelledCount: cancelled(r.id) }));
}

const DB_TO_ADMIN = { live: "live", pending_review: "pending", removed: "removed", draft: "other", needs_fixes: "other", needs_photo: "needs_photo" } as const;

/* ── Backend ──────────────────────────────────────────────────────────────── */
/*
 * Listing columns, never "*": since 0015_security_hardening.sql each audience
 * may read only some columns, and asking for one it can't read fails the
 * whole request. Keep these in step with the grants in that file.
 */
/** Signed out: what the home, explore and search pages and the cards show. */
const PUBLIC_COLS = "id,type,category,title,description,image,image_small,photo_credit,lat,lng,address,starts_at,ends_at,price,hours,price_range,source,source_name,source_url,operator_name,status,created_at";
/** Signed in: also booking details and the operator's contacts. */
const MEMBER_COLS = `${PUBLIC_COLS},capacity,stock,delivery,pickup,booking_url,booking_note,operator_id,operator_whatsapp,operator_merchant_code,updated_at`;
/** Read by owners and admins through listing_internals() (or directly before 0015). */
const INTERNAL_COLS = "id,check_result,image_candidate,status_before_removal";
const listingCols = () => (authUser ? MEMBER_COLS : PUBLIC_COLS);

/**
 * A listing read with the columns this visitor may see. If the sign-in ended
 * a moment ago (the request went out signed out), once more with the public ones.
 */
async function readWithCols<T extends { error: PostgrestError | null }>(run: (cols: string) => PromiseLike<T>): Promise<T> {
  const cols = listingCols();
  const res = await run(cols);
  if (res.error?.code === "42501" && cols !== PUBLIC_COLS) return run(PUBLIC_COLS);
  return res;
}

type InternalRow = Pick<ListingRow, "id" | "check_result" | "image_candidate" | "status_before_removal">;
const noFunction = (e: { code?: string }) => e.code === "PGRST202" || e.code === "42883";

/**
 * check_result (owners and admins), image_candidate and status_before_removal
 * (admins) for one listing or all the ones this person may see them for.
 */
async function internals(onlyId?: string): Promise<Map<string, InternalRow>> {
  let res = await allRows<InternalRow>((from, to) => sb().rpc("listing_internals", { only_id: onlyId ?? null }, { count: "exact" }).order("id").range(from, to), byId);
  // Before 0015 the function doesn't exist, and the columns can be read directly.
  if (res.error && noFunction(res.error)) {
    res = await allRows<InternalRow>((from, to) => {
      let q = sb().from("listings").select(INTERNAL_COLS, { count: "exact" });
      if (onlyId) q = q.eq("id", onlyId);
      return q.order("id").range(from, to);
    }, byId);
  }
  if (res.error) throw dbError(res.error, "We couldn't load the listing's check results. Try again.");
  return new Map(res.data.map((r) => [r.id, r]));
}

const withInternals = (rows: ListingRow[], m: Map<string, InternalRow>): ListingRow[] => rows.map((r) => ({ ...r, ...m.get(r.id) }));

/** Owners see their listing's check result, admins everything: fetch it for them. */
async function addInternals(row: ListingRow): Promise<ListingRow> {
  if (!me || (me.role !== "admin" && row.operator_id !== me.id)) return row;
  return withInternals([row], await internals(row.id))[0];
}

/**
 * Save one listing: update it, or insert it when it's new. Not an upsert:
 * "on conflict do update" needs read access to every column it writes, and
 * since 0015 nobody but the service role reads check_result or image_candidate.
 */
async function writeListing(row: Partial<ListingRow>): Promise<{ data: ListingRow | null; error: PostgrestError | null }> {
  const upd = await sb().from("listings").update(row).eq("id", row.id!).select(MEMBER_COLS).returns<ListingRow[]>();
  if (upd.error) return { data: null, error: upd.error };
  if (upd.data?.length) return { data: upd.data[0], error: null };
  return sb().from("listings").insert(row).select(MEMBER_COLS).single<ListingRow>();
}

// "*" so the app works both before and after 0005 adds cancelled_at.
const BOOKING_COLS = "*";

interface SourceRow { id: string; name: string; url: string; kind: ScrapeSource["kind"]; enabled: boolean; images_allowed: boolean; follow_links: number | null; notes: string | null; created_at: string; updated_at: string }
interface SettingsRow { interval_hours: number; auto_live: boolean; provider: string; model: string; paused: boolean; updated_at: string }
interface RunRow {
  id: string; trigger: ScrapeRun["trigger"]; source_id: string | null; requested_by: string | null; requested_at: string; status: ScrapeRunStatus;
  started_at: string | null; finished_at: string | null; pages: number | null; found: number | null; live: number | null; pending: number | null;
  updated: number | null; failed_sources: number | null; summary: string | null; error: string | null; log: unknown;
}
const toSource = (r: SourceRow): ScrapeSource => ({
  id: r.id, name: r.name, url: r.url, kind: r.kind, enabled: r.enabled, imagesAllowed: r.images_allowed,
  followLinks: r.follow_links ?? 0, notes: r.notes, createdAt: r.created_at, updatedAt: r.updated_at,
});
const noTable = (e: { code?: string }) => e.code === "42P01" || e.code === "PGRST205";
/** Friendly message when 0006 hasn't been run yet. */
function scrapeError(e: PostgrestError, fallback: string): StoreError {
  if (noTable(e) || /scrape_(sources|settings|runs)/.test(e.message ?? "")) {
    return new StoreError("The scraper controls aren't set up in the database yet. Ask the developer to run the scraper database update.");
  }
  return dbError(e, fallback);
}

/* ── Homepage sections, analytics and trips (0013) ────────────────────────── */
interface HomeRow {
  id: string; position: number; enabled: boolean; kind: HomeSection["kind"]; title: string; subtitle: string | null; mode: HomeSection["mode"];
  listing_ids: string[] | null; auto_type: ListingType | null; auto_category: string | null; auto_sort: HomeSection["autoSort"]; max_items: number; updated_at: string;
}
const toHome = (r: HomeRow): HomeSection => ({
  id: r.id, position: r.position, enabled: r.enabled, kind: r.kind, title: r.title, subtitle: r.subtitle, mode: r.mode, listingIds: r.listing_ids ?? [],
  autoType: r.auto_type, autoCategory: r.auto_category, autoSort: r.auto_sort, maxItems: r.max_items, updatedAt: r.updated_at,
});
const fromHome = (s: HomeSection) => ({
  id: s.id, enabled: s.enabled, kind: s.kind, title: s.title, subtitle: s.subtitle, mode: s.mode, listing_ids: s.listingIds,
  auto_type: s.autoType, auto_category: s.autoCategory, auto_sort: s.autoSort, max_items: s.maxItems,
});

interface TripItemRow { id: string; trip_id: string; listing_id: string; day: string | null; start_time: string | null; note: string; position: number }
interface TripRow {
  id: string; user_id: string; title: string; start_date: string | null; end_date: string | null; share_token: string | null;
  created_at: string; updated_at: string; trip_items?: TripItemRow[];
}
const toTripItem = (r: TripItemRow): TripItem => ({
  id: r.id, listingId: r.listing_id, day: r.day, startTime: r.start_time ? r.start_time.slice(0, 5) : null, note: r.note ?? "", position: r.position,
});
const toTrip = (r: TripRow): Trip => ({
  id: r.id, title: r.title, startDate: r.start_date, endDate: r.end_date, shareToken: r.share_token,
  items: (r.trip_items ?? []).map(toTripItem), createdAt: r.created_at, updatedAt: r.updated_at,
});

/** Friendly message when 0013 hasn't been run yet. */
function setupError(e: PostgrestError, what: string, fallback: string): StoreError {
  if (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42883") {
    return new StoreError(`${what} needs a database update that hasn't been run yet. Ask the developer to run 0013.`);
  }
  return dbError(e, fallback);
}
const tripError = (e: PostgrestError, fallback: string) => setupError(e, "Trip planning", fallback);

async function myTripRow(): Promise<TripRow | null> {
  const u = await requireMe();
  const { data, error } = await sb()
    .from("trips")
    .select("*, trip_items(*)")
    .eq("user_id", u.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle<TripRow>();
  if (error) throw tripError(error, "We couldn't load your trip. Try again.");
  return data;
}

async function ensureTrip(): Promise<TripRow> {
  const have = await myTripRow();
  if (have) return have;
  const { data, error } = await sb().from("trips").insert({}).select("*, trip_items(*)").single<TripRow>();
  if (error || !data) throw tripError(error!, "We couldn't start your trip. Try again.");
  return data;
}

/** Admin analytics only exist in the admin site build, so the public bundle doesn't carry them. */
const adminSiteOnly = (): Promise<never> => Promise.reject(new StoreError("This is only available on the admin site."));
const analyticsError = (e: PostgrestError, fallback: string) => setupError(e, "Listing views and clicks", fallback);
const num = (n: unknown) => (typeof n === "number" ? n : Number(n) || 0);

export const remoteBackend: Backend = {
  async init() {
    const client = sb();
    const { data } = await client.auth.getSession();
    try {
      await loadUser(data.session?.user ?? null);
    } catch {
      // Offline or the database isn't set up yet: carry on signed out of the
      // profile; the next auth event or page load tries again.
      me = null;
    }
    client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") recovering = true;
      const next = session?.user ?? null;
      // Don't call Supabase inside this callback (it can deadlock); defer.
      setTimeout(() => {
        if (event === "SIGNED_OUT" || !next) {
          if (me || authUser) void loadUser(null);
          return;
        }
        if (event === "USER_UPDATED" || next.id !== me?.id) void loadUser(next).catch(() => {});
        else authUser = next;
      }, 0);
    });
  },

  currentUser: () => me,

  async refreshAccount() {
    const u = authUser;
    if (!u || !me) return;
    const { profile, operator } = await readAccount(u);
    if (!me || authUser?.id !== u.id) return; // signed out, or someone else signed in, meanwhile
    const next = toUser(profile, operator, u);
    if (JSON.stringify(next) === JSON.stringify(me)) return;
    me = next;
    emit();
  },

  signIn: passwordSignIn,

  async signUp(input) {
    const { name, email } = validateSignUp(input);
    const { data, error } = await sb().auth.signUp({
      email,
      password: input.password,
      options: { data: { name, consent: true, consent_version: PRIVACY_VERSION }, emailRedirectTo: returnUrl() },
    });
    if (error) throw authError(error, "That didn't work. Try again.");
    if (!data.session || !data.user) {
      // Email confirmation is on: the account exists once they click the link.
      throw new NeedsEmailConfirmation(`Almost done: we sent a link to ${email}. Open it to confirm your email, then sign in.`);
    }
    const u = await loadUser(data.user);
    if (!u) throw new StoreError("That didn't work. Try again.");
    return u;
  },

  async testSignIn(kind: TestAccount) {
    const pw = import.meta.env.VITE_TEST_PASSWORD;
    if (!pw) throw new StoreError("Test accounts aren't set up on this copy of the app.");
    try {
      return await passwordSignIn(`${kind}@test.invalid`, pw);
    } catch (e) {
      if (e instanceof StoreError && /don't match/.test(e.message)) {
        throw new StoreError(`The ${kind} test account isn't set up yet. Ask the developer to create it.`);
      }
      throw e;
    }
  },

  async signOut() {
    // This device only: the default ("global") also ended the account's sign-in on
    // every other browser, e.g. the admin site broke when the public site signed out.
    await sb().auth.signOut({ scope: "local" });
    await loadUser(null);
  },

  async requestPasswordReset(email, redirectTo) {
    const e = validateResetEmail(email);
    const { error } = await sb().auth.resetPasswordForEmail(e, { redirectTo });
    // Only say what the person can act on (offline, too many tries); anything else gets the same answer as success.
    if (error && (error.status === 429 || (error.code ?? "").startsWith("over_") || /failed to fetch|network/i.test(error.message ?? ""))) {
      throw authError(error, "That didn't work. Try again.");
    }
    return { localToken: null };
  },

  async setNewPassword(password) {
    validateNewPassword(password);
    const { data: s } = await sb().auth.getSession();
    if (!s.session) throw new StoreError(RESET_LINK_INVALID);
    const { data, error } = await sb().auth.updateUser({ password });
    if (error || !data.user) throw authError(error ?? {}, "Your new password didn't save. Try again.");
    recovering = false;
    const u = await loadUser(data.user);
    if (!u) throw new StoreError("Your new password is saved. Sign in with it.");
    return u;
  },

  async saveOperatorProfile(userId: string, profile: Omit<OperatorProfile, "since">) {
    const u = await requireMe();
    if (u.id !== userId) throw new StoreError("Sign in again to continue.");
    const { error } = await sb().from("operators").upsert(
      { user_id: u.id, business: profile.business, kinds: profile.kinds, phone: profile.phone, whatsapp: profile.whatsapp, merchant_code: profile.merchantCode },
      { onConflict: "user_id" },
    );
    if (error) throw dbError(error, "We couldn't save your operator details. Try again.");
    const updated = await loadUser(u);
    if (!updated) throw new StoreError("Sign in again to continue.");
    return updated;
  },

  async listOperators() {
    const { data, error } = await allRows<OperatorRow & { profiles: ProfileRow | null }>((from, to) => sb()
      .from("operators")
      .select("user_id,business,kinds,phone,whatsapp,merchant_code,since,profiles(*)", { count: "exact" })
      .order("since", { ascending: false }).order("user_id").range(from, to), (r) => r.user_id);
    if (error) throw dbError(error, "We couldn't load operators.");
    return data
      .filter((r) => r.profiles)
      .map((r) => toUser(r.profiles!, r, null));
  },

  async listListings(opts = {}) {
    const { data, error } = await readWithCols((cols) => allRows<ListingRow>((from, to) => {
      let q = sb().from("listings").select(cols, { count: "exact" });
      if (!opts.includeHidden) q = q.eq("status", "live");
      return q.order("created_at", { ascending: true }).order("id").range(from, to);
    }, byId));
    if (error) throw dbError(error, "We couldn't load listings. Try again.");
    // includeHidden is the admin's full list: with the check results and candidate photos.
    if (opts.includeHidden) return withInternals(data, await internals()).map((r) => toListing(r, "live"));
    const rows = data.map((r) => toListing(r, "live"));
    const now = Date.now();
    return rows.filter((l) => !isPastEvent(l, now));
  },

  async getListing(id) {
    const { data, error } = await readWithCols((cols) => sb().from("listings").select(cols).eq("id", id).maybeSingle<ListingRow>());
    if (error) throw dbError(error, "We couldn't load that listing. Try again.");
    return data ? toListing(await addInternals(data)) : null;
  },

  async getOwnListing(id, ownerId) {
    const { data, error } = await sb().from("listings").select(MEMBER_COLS).eq("id", id).eq("operator_id", ownerId).maybeSingle<ListingRow>();
    if (error) throw dbError(error, "We couldn't load that listing. Try again.");
    return data ? toListing(await addInternals(data)) : null;
  },

  async saveListing(l) {
    const listing = { ...l };
    if (listing.image?.startsWith("data:")) listing.image = await uploadPhoto(listing.image, listing.id);
    let { data, error } = await writeListing(toRow(listing));
    // Before 0007, operators can't save 'pending_review': fall back to the old
    // flow (the database's own rules decide 'live'; the moderate function then
    // leaves it as it is).
    if (error && listing.status === "pending" && !listing.lastFixes?.length && /can't set that status/i.test(error.message)) {
      ({ data, error } = await writeListing(toRow({ ...listing, status: "live" })));
    }
    if (error || !data) throw dbError(error, "We couldn't save your listing. Try again.");
    emit();
    return toListing(await addInternals(data));
  },

  async saveListings(list) {
    if (!list.length) return;
    const rows = list.map(toRow);
    // New listings (the admin import) in one go. Not an upsert: see writeListing.
    const { error } = await sb().from("listings").insert(rows);
    if (error?.code === "23505") {
      // Some are already there: save them one at a time.
      for (const r of rows) {
        const { error: e } = await writeListing(r);
        if (e) throw dbError(e, "We couldn't save these listings. Try again.");
      }
    } else if (error) {
      throw dbError(error, "We couldn't save these listings. Try again.");
    }
    emit();
  },

  async listMyListings(ownerId) {
    const { data, error } = await allRows<ListingRow>((from, to) => sb().from("listings").select(MEMBER_COLS, { count: "exact" })
      .eq("operator_id", ownerId).order("created_at", { ascending: false }).order("id").range(from, to), byId);
    if (error) throw dbError(error, "We couldn't load your listings. Try again.");
    if (!data.length) return [];
    return withInternals(data, await internals()).map((r) => toListing(r));
  },

  async removedIds() {
    const { data, error } = await allRows<{ id: string }>((from, to) => sb().from("listings").select("id", { count: "exact" })
      .eq("status", "removed").order("id").range(from, to), byId);
    if (error) throw dbError(error, "We couldn't load listings. Try again.");
    return data.map((r) => r.id);
  },

  async setTakenDown(id, down) {
    if (down) {
      // 0011 remembers the status it had (status_before_removal) in a trigger.
      const { data, error } = await sb().from("listings").update({ status: "removed" }).eq("id", id).select("id");
      if (error) throw dbError(error, "That didn't work. Try again.");
      if (!data?.length) throw new StoreError("Only the Epiphany team can do that.");
      emit();
      return null;
    }
    // Restore: never publish something nobody reviewed. Back to live only if it
    // was live and still passes the check; otherwise where it was, or review.
    const { data: found, error: readErr } = await sb().from("listings").select(MEMBER_COLS).eq("id", id).maybeSingle<ListingRow>();
    if (readErr) throw dbError(readErr, "That didn't work. Try again.");
    if (!found) throw new StoreError("That listing no longer exists.");
    const row = await addInternals(found);
    const before = row.status_before_removal ?? null;
    const r = checkListing(toListing({ ...row, status: "live" }));
    const fixes = r.fixes.map((f) => f.text);
    let patch: Partial<ListingRow>;
    if (before === "live" && r.pass) patch = { status: "live", check_result: { pass: true, fixes: [] } };
    else if (before === "live" || before === "needs_fixes" || before === "draft") patch = { status: "needs_fixes", check_result: { pass: false, fixes: fixes.length ? fixes : row.check_result?.fixes ?? [] } };
    else if (before === "needs_photo") patch = { status: "needs_photo", check_result: row.check_result };
    else patch = { status: "pending_review", check_result: { pass: r.pass, fixes, flags: ["Restored after a take-down. Check it before it goes live."] } };
    const { data, error } = await sb().from("listings").update(patch).eq("id", id).select("id");
    if (error) throw dbError(error, "That didn't work. Try again.");
    if (!data?.length) throw new StoreError("Only the Epiphany team can do that.");
    emit();
    return toListing({ ...row, ...patch } as ListingRow).status;
  },

  async reviewListing(id, approve, fixes) {
    const { data, error } = await sb()
      .from("listings")
      .update({ status: approve ? "live" : "needs_fixes", check_result: { pass: approve, fixes: approve ? [] : fixes?.length ? fixes : ["Rejected in review."] } })
      .eq("id", id)
      .select("id");
    if (error) throw dbError(error, "That didn't work. Try again.");
    if (!data?.length) throw new StoreError("Only the Epiphany team can do that.");
    emit();
  },

  async createBooking(b) {
    const row = {
      listing_id: b.listingId, user_id: b.userId, title: b.title, type: b.type, name: b.name.trim(),
      qty: b.qty, day: b.day, fulfilment: b.fulfilment, note: b.note ?? "",
    };
    // Booking codes are short; on the rare clash, try again with a new one.
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await sb().from("bookings").insert(row).select(BOOKING_COLS).single<BookingRow>();
      if (!error) {
        emit();
        return toBooking(data);
      }
      if (error.code !== "23505") throw dbError(error, "We couldn't save your booking. Try again.");
    }
    throw new StoreError("We couldn't save your booking. Try again.");
  },

  async listMyBookings(userId) {
    const { data, error } = await allRows<BookingRow>((from, to) => sb().from("bookings").select(BOOKING_COLS, { count: "exact" })
      .eq("user_id", userId).order("created_at", { ascending: false }).order("id").range(from, to), byId);
    if (error) throw dbError(error, "We couldn't load your bookings. Try again.");
    return data.map(toBooking);
  },

  async listBookingsForMyListings(ownerId) {
    // 0001 lets operators read bookings on their own listings.
    // Filtered through the listing, not by a list of ids: that grows with every listing until the address is too long to send.
    const { data, error } = await allRows<BookingRow>((from, to) => sb().from("bookings").select("*, listings!inner(operator_id)", { count: "exact" })
      .eq("listings.operator_id", ownerId).order("created_at", { ascending: false }).order("id").range(from, to), byId);
    if (error) throw dbError(error, "We couldn't load bookings for your listings. Try again.");
    return data.map(toBooking);
  },

  async cancelMyBooking(id) {
    const uidNow = me?.id;
    if (!uidNow) throw new StoreError("Sign in again to continue.");
    const { data, error } = await sb().from("bookings").update({ cancelled_at: new Date().toISOString() }).eq("id", id).eq("user_id", uidNow).is("cancelled_at", null).select("id");
    if (error) throw dbError(error, "We couldn't cancel that booking. Try again.");
    if (!data?.length) throw new StoreError("That booking is already cancelled, or can't be cancelled here. Contact the organiser.");
    emit();
  },

  async bookedCount(listingId) {
    // 0011: public.listing_booked counts non-cancelled places or items on a live listing.
    const { data, error } = await sb().rpc("listing_booked", { lid: listingId });
    if (error || typeof data !== "number") return null;
    return data;
  },
  async listSaved(userId) {
    const { data, error } = await allRows<{ listing_id: string; listings: ListingRow | null }>((from, to) => sb()
      .from("saved")
      .select(`listing_id, created_at, listings(${MEMBER_COLS})`, { count: "exact" })
      .eq("user_id", userId)
      .order("created_at", { ascending: false }).order("listing_id").range(from, to), (r) => r.listing_id);
    if (error) throw dbError(error, "We couldn't load your saved list. Try again.");
    const now = Date.now();
    // Row-level security on listings hides ones that were taken down (null here).
    return data
      .filter((r) => r.listings?.status === "live")
      .map((r) => toListing(r.listings!))
      .filter((l) => !isPastEvent(l, now));
  },

  async toggleSaved(userId, listingId) {
    const u = await requireMe();
    if (u.id !== userId) throw new StoreError("Sign in again to continue.");
    const del = await sb().from("saved").delete().eq("user_id", u.id).eq("listing_id", listingId).select("listing_id");
    if (del.error) throw dbError(del.error, "We couldn't update your saved list. Try again.");
    if (del.data?.length) {
      emit();
      return false;
    }
    const { error } = await sb().from("saved").insert({ user_id: u.id, listing_id: listingId });
    // 23505: already saved (a second tap from another tab); that's fine.
    if (error && error.code !== "23505") throw dbError(error, "We couldn't save that. Try again.");
    emit();
    return true;
  },

  async isSaved(userId, listingId) {
    const { data, error } = await sb().from("saved").select("listing_id").eq("user_id", userId).eq("listing_id", listingId).maybeSingle();
    if (error) throw dbError(error, "We couldn't check your saved list.");
    return !!data;
  },
  /* ── Admin area ─────────────────────────────────────────────────────────── */
  async adminStats() {
    const { data, error } = await sb().rpc("admin_stats");
    if (error) {
      if (/admin_stats|function/i.test(error.message) && error.code !== "42501") {
        throw new StoreError("The overview needs a database update that hasn't been run yet. Ask the developer to run it.");
      }
      throw dbError(error, "We couldn't load the overview.");
    }
    const raw = data as Omit<AdminStats, "listings"> & { listings: Record<string, number> };
    const listings = emptyListingCounts();
    for (const [k, n] of Object.entries(raw.listings ?? {})) {
      const [type, status] = k.split(":") as [ListingType, keyof typeof DB_TO_ADMIN];
      if (listings[type]) listings[type][DB_TO_ADMIN[status] ?? "other"] += n;
    }
    // Scraper numbers from scrape_runs (0006) when it exists; otherwise the listing-based ones.
    let scrape: Pick<AdminStats, "scraped24h" | "lastScrapedAt" | "lastRun"> = { scraped24h: raw.scraped24h, lastScrapedAt: raw.lastScrapedAt, lastRun: null };
    const since = new Date(Date.now() - 864e5).toISOString();
    const [recent, last, events] = await Promise.all([
      sb().from("scrape_runs").select("found").gte("finished_at", since),
      sb().from("scrape_runs").select("status, requested_at, started_at, finished_at").neq("status", "cancelled").order("requested_at", { ascending: false }).limit(1),
      allRows<{ id: string; starts_at: string | null; ends_at: string | null }>((from, to) => sb().from("listings").select("id, starts_at, ends_at", { count: "exact" })
        .eq("type", "event").eq("status", "live").order("id").range(from, to), byId),
    ]);
    // Only a database without 0006 falls back to the listing-based numbers; any other failure is a failure, not "No runs yet".
    const bad = [recent.error, last.error].find((e) => e && !noTable(e)) ?? events.error;
    if (bad) throw dbError(bad, "We couldn't load the overview.");
    // Counted here by the rule the site lists events by: admin_stats drops events already under way that have no end time.
    const now = Date.now();
    const upcoming = (days: number) => (events.data ?? []).filter((e) => e.starts_at && eventEndMs({ date: e.starts_at, endsAt: e.ends_at }) >= now && Date.parse(e.starts_at) < now + days * 864e5).length;
    if (!recent.error && !last.error) {
      const l = (last.data ?? [])[0] as { status: ScrapeRunStatus; requested_at: string; started_at: string | null; finished_at: string | null } | undefined;
      scrape = {
        scraped24h: ((recent.data ?? []) as { found: number | null }[]).reduce((n, r) => n + (r.found ?? 0), 0),
        lastScrapedAt: l ? l.finished_at ?? l.started_at ?? l.requested_at : null,
        lastRun: l ? { at: l.finished_at ?? l.started_at ?? l.requested_at, status: l.status } : null,
      };
    }
    return { ...raw, listings, eventsThisWeek: upcoming(7), eventsThisMonth: upcoming(30), ...scrape };
  },

  async adminListUsers() {
    try {
      const { users } = await adminFn<{ users: FnUser[] }>({ action: "listUsers" });
      return users
        .map((u) => ({
          ...toUser({ ...u.profile, email: u.email || u.profile.email }, u.operator, null),
          lastSignInAt: u.lastSignInAt,
          listingCount: u.listings,
          bookingCount: u.bookings,
          cancelledCount: u.cancelledBookings,
          profileMissing: u.profileMissing || undefined,
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (e) {
      // Function not deployed yet: admins can still see accounts from the tables.
      if (e instanceof StoreError && e.message === NO_FUNCTION) return (await usersFromTables()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      throw e;
    }
  },

  async adminCreateUser({ name, email, password, role }) {
    try {
      await adminFn({ action: "createUser", name, email, password, role });
    } catch (e) {
      if (e instanceof StoreError && /already exists/i.test(e.message)) throw new AccountExists(e.message);
      throw e;
    }
    emit();
  },

  async adminRepairProfile(userId) {
    await adminFn({ action: "repairProfile", userId });
    emit();
  },

  async adminSetRole(userId, role) {
    await adminFn({ action: "setRole", userId, role });
    if (userId === me?.id) await loadUser(authUser);
    emit();
  },

  async adminSetSuspended(userId, suspended) {
    await adminFn({ action: "setSuspended", userId, suspended });
    emit();
  },

  async adminDeleteUser(userId) {
    await adminFn({ action: "deleteUser", userId });
    emit();
  },

  async adminSaveOperator(userId, profile) {
    const { error } = await sb().from("operators").upsert(
      { user_id: userId, business: profile.business, kinds: profile.kinds, phone: profile.phone, whatsapp: profile.whatsapp, merchant_code: profile.merchantCode },
      { onConflict: "user_id" },
    );
    if (error) throw dbError(error, "We couldn't save the operator details. Try again.");
    emit();
  },

  async adminRevokeOperator(userId) {
    // Operator status first: once it's gone they can't post or edit, even if
    // taking the listings down then fails (that can be retried from Listings).
    const { data, error } = await sb().from("operators").delete().eq("user_id", userId).select("user_id");
    if (error) throw dbError(error, "We couldn't remove operator status. Try again.");
    if (!data?.length) throw new StoreError("Only Epiphany admins can do that.");
    const l = await sb().from("listings").update({ status: "removed" }).eq("operator_id", userId).neq("status", "removed");
    emit();
    if (l.error) throw new StoreError("Operator status is removed, but their listings are still up. Take them down from Listings.");
  },

  async adminListBookings() {
    const { data, error } = await allRows<BookingRow & { listings: { operator_id: string | null; operator_name: string | null } | null }>((from, to) => sb().from("bookings")
      .select("*, listings(operator_id, operator_name)", { count: "exact" }).order("created_at", { ascending: false }).order("id").range(from, to), byId);
    if (error) throw dbError(error, "We couldn't load bookings.");
    return data.map(
      (r): AdminBooking => ({ ...toBooking(r), operatorId: r.listings?.operator_id ?? null, operatorName: r.listings?.operator_name ?? null, listingExists: !!r.listings }),
    );
  },

  async adminCancelBooking(id) {
    const { data, error } = await sb().from("bookings").update({ cancelled_at: new Date().toISOString() }).eq("id", id).select("id");
    if (error) throw dbError(error, "We couldn't cancel that booking. Try again.");
    if (!data?.length) throw new StoreError("Only Epiphany admins can do that.");
    emit();
  },

  async deleteListing(id) {
    const { data, error } = await sb().from("listings").delete().eq("id", id).select("id");
    if (error) throw dbError(error, "We couldn't delete that listing. Try again.");
    if (!data?.length) throw new StoreError("That listing can't be deleted here. A listing taken down by Epiphany can only be removed by the Epiphany team.");
    emit();
  },

  /* Scraper control (0006_scraper_control.sql). All three tables are admin-only under RLS. */
  scraperCanRun: true,
  async scraperSources() {
    const { data, error } = await sb().from("scrape_sources").select("*").order("name");
    if (error) throw scrapeError(error, "We couldn't load the scraper sources.");
    return (data as SourceRow[]).map(toSource);
  },
  async scraperSaveSource(s, isNew) {
    const row = {
      id: s.id, name: s.name.trim(), url: s.url.trim(), kind: s.kind, enabled: s.enabled,
      images_allowed: s.imagesAllowed, follow_links: Math.max(0, Math.round(s.followLinks || 0)), notes: s.notes?.trim() || null,
    };
    const { error } = isNew
      ? await sb().from("scrape_sources").insert(row)
      : await sb().from("scrape_sources").update(row).eq("id", s.id);
    if (error) {
      if (error.code === "23505") throw new StoreError("A source with that ID already exists. Pick another ID.");
      throw scrapeError(error, "We couldn't save that source.");
    }
    emit();
  },
  async scraperDeleteSource(id) {
    const { error } = await sb().from("scrape_sources").delete().eq("id", id);
    if (error) throw scrapeError(error, "We couldn't delete that source.");
    emit();
  },
  async scraperSettings() {
    const { data, error } = await sb().from("scrape_settings").select("*").eq("id", 1).maybeSingle();
    if (error) throw scrapeError(error, "We couldn't load the scraper settings.");
    if (!data) return null;
    const r = data as SettingsRow;
    return { intervalHours: r.interval_hours, autoLive: r.auto_live, provider: r.provider, model: r.model, paused: r.paused, updatedAt: r.updated_at };
  },
  async scraperSaveSettings(p) {
    const row: Partial<SettingsRow> = {};
    if (p.intervalHours !== undefined) row.interval_hours = p.intervalHours;
    if (p.autoLive !== undefined) row.auto_live = p.autoLive;
    if (p.provider !== undefined) row.provider = p.provider.trim();
    if (p.model !== undefined) row.model = p.model.trim();
    if (p.paused !== undefined) row.paused = p.paused;
    const { error } = await sb().from("scrape_settings").update(row).eq("id", 1);
    if (error) throw scrapeError(error, "We couldn't save the scraper settings.");
    emit();
  },
  async scraperRuns() {
    const { data, error } = await sb().from("scrape_runs").select("*").order("requested_at", { ascending: false }).limit(50);
    if (error) throw scrapeError(error, "We couldn't load the scraper runs.");
    const rows = data as RunRow[];
    const ids = [...new Set(rows.map((r) => r.requested_by).filter((x): x is string => !!x))];
    const names = new Map<string, string>();
    if (ids.length) {
      const { data: ps } = await sb().from("profiles").select("id, name").in("id", ids);
      for (const p of (ps ?? []) as { id: string; name: string }[]) names.set(p.id, p.name);
    }
    return rows.map((r) => ({
      id: r.id, trigger: r.trigger, sourceId: r.source_id, requestedBy: r.requested_by,
      requestedByName: r.requested_by ? names.get(r.requested_by) ?? null : null, requestedAt: r.requested_at,
      status: r.status, startedAt: r.started_at, finishedAt: r.finished_at, pages: r.pages, found: r.found, live: r.live,
      pending: r.pending, updated: r.updated, failedSources: r.failed_sources, summary: r.summary, error: r.error, log: r.log,
    }));
  },
  async scraperRequestRun(sourceId) {
    // 0006: admins may write only trigger and source_id (status defaults to
    // 'queued'); the database fills requested_by from the session.
    const { error } = await sb().from("scrape_runs").insert({ trigger: "manual", source_id: sourceId });
    if (error) {
      if (error.code === "23505") throw new StoreError("A run is already waiting to start. Wait for it, or cancel it first.");
      throw scrapeError(error, "We couldn't start a run.");
    }
    emit();
  },
  async scraperCancelRun(id) {
    const { data, error } = await sb().from("scrape_runs").update({ status: "cancelled" }).eq("id", id).eq("status", "queued").select("id");
    if (error) throw scrapeError(error, "We couldn't cancel that run.");
    if (!data?.length) throw new StoreError("That run has already started, so it can't be cancelled now.");
    emit();
  },
  async scraperFailRun(id) {
    // 0011 lets admins move a run from 'running' to 'failed' (status, finished_at, error only).
    const { data, error } = await sb()
      .from("scrape_runs")
      .update({ status: "failed", finished_at: new Date().toISOString(), error: "Marked as failed by an admin: the worker stopped mid-run." })
      .eq("id", id)
      .eq("status", "running")
      .select("id");
    if (error) throw scrapeError(error, "We couldn't mark that run as failed. Ask the developer to run the latest database update.");
    if (!data?.length) throw new StoreError("That run isn't running any more. Refresh to see how it ended.");
    emit();
  },

  /* Automatic check: the "moderate" Edge Function runs the rules and the AI check, then sets the status with the service role. */
  moderationAvailable: true,
  async moderateListing(id) {
    const { data, error } = await sb().functions.invoke("moderate", { body: { listingId: id } });
    if (error || !data) throw new StoreError(MODERATION_DOWN);
    const r = data as { status: DbStatus; fixes?: string[]; reasons?: string[] };
    const status: ModerationResult["status"] = r.status === "live" ? "live" : r.status === "pending_review" ? "pending" : r.status === "needs_photo" ? "needs_photo" : "rejected";
    emit();
    return { status, fixes: r.fixes ?? [], reasons: r.reasons ?? [] };
  },
  async markModerationUnavailable(id) {
    // The listing was saved as pending_review; record why it waits for an admin.
    await sb().from("listings").update({ check_result: { pass: true, fixes: [], flags: [MODERATION_DOWN] } }).eq("id", id).eq("status", "pending_review");
    emit();
  },
  async adminRemovePhoto(id) {
    const clear = { image: null, image_small: null, photo_credit: null, image_candidate: null, check_result: { pass: false, fixes: [NEEDS_PHOTO_FIX], flags: [] } };
    let res = await sb().from("listings").update({ ...clear, status: "needs_photo" }).eq("id", id).neq("status", "removed").select("id");
    // Before 0006 there is no needs_photo status: fall back to "needs fixes".
    if (res.error && /needs_photo|check constraint|invalid input value/i.test(res.error.message)) {
      res = await sb().from("listings").update({ ...clear, status: "needs_fixes" }).eq("id", id).neq("status", "removed").select("id");
    }
    if (res.error) throw dbError(res.error, "We couldn't remove the photo. Try again.");
    if (!res.data?.length) throw new StoreError("Only the Epiphany team can do that, and not on a taken-down listing.");
    emit();
  },

  async adminImportCandidatePhoto(id) {
    try {
      const r = await adminFn<{ url?: string }>({ action: "importCandidatePhoto", listingId: id });
      if (!r?.url) throw new PhotoImportUnavailable("The server didn't send the photo back.");
      return r.url;
    } catch (e) {
      // Not deployed (404 / no connection), or an older admin function that
      // doesn't know this action yet: the photo has to be added by hand.
      if (e instanceof StoreError && (e.message === NO_FUNCTION || /unknown action|invalid userId/i.test(e.message))) throw new PhotoImportUnavailable(e.message);
      throw e;
    }
  },

  /* Homepage sections (0013): anyone reads the enabled ones; only admins change them (RLS). */
  async homeSections() {
    const { data, error } = await sb().from("home_sections").select("*").eq("enabled", true).order("position");
    if (error) throw setupError(error, "The editable homepage", "We couldn't load the homepage.");
    return (data as HomeRow[]).map(toHome);
  },

  async listingPopularity() {
    // 0013: a popularity rank per live listing over the last 30 days (higher = more viewed; not real counts).
    const { data, error } = await allRows<{ listing_id: string; views: number }>((from, to) => sb().rpc("listing_popularity", {}, { count: "exact" }).order("listing_id").range(from, to), (r) => r.listing_id);
    if (error) return {};
    const out: Record<string, number> = {};
    for (const r of data) out[r.listing_id] = num(r.views);
    return out;
  },

  adminHomeSections: __ADMIN_SITE__
    ? async () => {
        const { data, error } = await sb().from("home_sections").select("*").order("position");
        if (error) throw setupError(error, "The homepage editor", "We couldn't load the homepage sections.");
        return (data as HomeRow[]).map(toHome);
      }
    : adminSiteOnly,

  adminSaveHomeSection: __ADMIN_SITE__
    ? async (section, isNew) => {
        const clean = validateHomeSection(section);
        if (isNew) {
          const { data: last } = await sb().from("home_sections").select("position").order("position", { ascending: false }).limit(1);
          const position = ((last as { position: number }[] | null)?.[0]?.position ?? -1) + 1;
          const { error } = await sb().from("home_sections").insert({ ...fromHome(clean), position });
          if (error) throw setupError(error, "The homepage editor", "We couldn't add that section. Try again.");
        } else {
          const { data, error } = await sb().from("home_sections").update(fromHome(clean)).eq("id", clean.id).select("id");
          if (error) throw setupError(error, "The homepage editor", "We couldn't save that section. Try again.");
          if (!data?.length) throw new StoreError("That section no longer exists, or only admins can change it. Refresh the page.");
        }
        emit();
      }
    : adminSiteOnly,

  adminDeleteHomeSection: __ADMIN_SITE__
    ? async (id) => {
        const { error } = await sb().from("home_sections").delete().eq("id", id);
        if (error) throw setupError(error, "The homepage editor", "We couldn't delete that section. Try again.");
        emit();
      }
    : adminSiteOnly,

  adminReorderHomeSections: __ADMIN_SITE__
    ? async (ids) => {
        for (let i = 0; i < ids.length; i++) {
          const { error } = await sb().from("home_sections").update({ position: i }).eq("id", ids[i]);
          if (error) {
            emit();
            throw setupError(error, "The homepage editor", "We couldn't save the new order. Try again.");
          }
        }
        emit();
      }
    : adminSiteOnly,

  /* Listing analytics (0013). */
  async trackListingEvent(e) {
    try {
      // The database checks everything and drops refused events without an error.
      await sb().rpc("track_listing_event", { lid: e.listingId, kind: e.kind, sid: e.sessionId, ref: e.referrer, dev: e.device });
    } catch {
      /* never bother the visitor with analytics */
    }
  },

  adminListingStats: __ADMIN_SITE__
    ? async (fromIso, toIso) => {
        const { data, error } = await allRows<Record<string, unknown>>((from, to) => sb().rpc("admin_listing_stats", { from_ts: fromIso, to_ts: toIso }, { count: "exact" }).order("id").range(from, to), (r) => String(r.id));
        if (error) throw analyticsError(error, "We couldn't load the numbers. Try again.");
        return data.map((r) => ({
          id: String(r.id), title: String(r.title ?? ""), type: r.type as ListingType, views: num(r.views), uniqueVisitors: num(r.unique_visitors),
          signedInVisitors: num(r.signed_in_visitors), bookClicks: num(r.book_clicks), officialLink: num(r.official_link), directions: num(r.directions),
          shares: num(r.shares), saves: num(r.saves), contact: num(r.contact), bookings: num(r.bookings),
          conversion: r.conversion == null ? null : num(r.conversion),
        }));
      }
    : adminSiteOnly,

  adminListingDaily: __ADMIN_SITE__
    ? async (id, fromIso, toIso) => {
        const { data, error } = await sb().rpc("admin_listing_daily", { lid: id, from_ts: fromIso, to_ts: toIso });
        if (error) throw analyticsError(error, "We couldn't load the daily numbers. Try again.");
        return (data as { day: string; views: number; clicks: number }[]).map((r) => ({ day: r.day.slice(0, 10), views: num(r.views), clicks: num(r.clicks) }));
      }
    : adminSiteOnly,

  adminSiteAnalytics: __ADMIN_SITE__
    ? async (fromIso, toIso) => {
        const { data, error } = await sb().rpc("admin_site_analytics", { from_ts: fromIso, to_ts: toIso });
        if (error) throw analyticsError(error, "We couldn't load the site numbers. Try again.");
        const r = (data ?? {}) as { totals?: Record<string, number>; daily?: Record<string, string | number>[]; referrers?: { key: string; count: number }[]; devices?: { key: DeviceKind; count: number }[]; kinds?: { key: ListingEventKind; count: number }[] };
        const t = r.totals ?? {};
        return {
          totals: {
            views: num(t.views), visitors: num(t.visitors), newVisitors: num(t.new_visitors), signedIn: num(t.signed_in), clicks: num(t.clicks),
            clickers: num(t.clickers), bookClicks: num(t.book_clicks), bookClickers: num(t.book_clickers), bookings: num(t.bookings),
            signups: num(t.signups), listingsSeen: num(t.listings_seen),
          },
          daily: (r.daily ?? []).map((d) => ({ day: String(d.day).slice(0, 10), views: num(d.views), visitors: num(d.visitors), clicks: num(d.clicks), bookings: num(d.bookings), signups: num(d.signups) })),
          referrers: (r.referrers ?? []).map((x) => ({ key: x.key, count: num(x.count) })),
          devices: (r.devices ?? []).map((x) => ({ key: x.key, count: num(x.count) })),
          kinds: (r.kinds ?? []).map((x) => ({ key: x.key, count: num(x.count) })),
        };
      }
    : adminSiteOnly,

  adminListingBreakdown: __ADMIN_SITE__
    ? async (id, fromIso, toIso) => {
        const { data, error } = await sb().rpc("admin_listing_breakdown", { lid: id, from_ts: fromIso, to_ts: toIso });
        if (error) throw analyticsError(error, "We couldn't load where visitors came from. Try again.");
        const r = (data ?? {}) as { referrers?: { key: string; count: number }[]; devices?: { key: DeviceKind; count: number }[]; anonymous_visitors?: number };
        return {
          referrers: (r.referrers ?? []).map((x) => ({ key: x.key, count: num(x.count) })),
          devices: (r.devices ?? []).map((x) => ({ key: x.key, count: num(x.count) })),
          anonymousVisitors: num(r.anonymous_visitors),
        };
      }
    : adminSiteOnly,

  adminListingPeople: __ADMIN_SITE__
    ? async (id, fromIso, toIso) => {
        const { data, error } = await sb().rpc("admin_listing_people", { lid: id, from_ts: fromIso, to_ts: toIso });
        if (error) throw analyticsError(error, "We couldn't load who viewed this listing. Try again.");
        return (data as { user_id: string; name: string | null; email: string | null; counts: Partial<Record<ListingEventKind, number>> | null; last_seen: string }[]).map((r) => ({
          userId: r.user_id, name: r.name || r.email?.split("@")[0] || "Epiphany user", email: r.email ?? "", counts: r.counts ?? {}, lastSeen: r.last_seen,
        }));
      }
    : adminSiteOnly,

  async ownerListingStats(fromIso, toIso) {
    const { data, error } = await allRows<{ id: string; views: number; clicks: number }>((from, to) => sb().rpc("owner_listing_stats", { from_ts: fromIso, to_ts: toIso }, { count: "exact" }).order("id").range(from, to), byId);
    if (error) throw analyticsError(error, "We couldn't load your listing numbers.");
    return data.map((r) => ({ id: r.id, views: num(r.views), clicks: num(r.clicks) }));
  },

  /* My trip (0013): row-level security keeps each trip to its owner. */
  async getMyTrip() {
    const r = await myTripRow();
    return r ? toTrip(r) : null;
  },

  async saveTripDetails(d) {
    const clean = validateTrip(d);
    const t = await ensureTrip();
    const { data, error } = await sb()
      .from("trips")
      .update({ title: clean.title, start_date: clean.startDate, end_date: clean.endDate })
      .eq("id", t.id)
      .select("*, trip_items(*)")
      .single<TripRow>();
    if (error || !data) throw tripError(error!, "We couldn't save your trip dates. Try again.");
    emit();
    return toTrip(data);
  },

  async addTripItem(i) {
    validateTripItem(i);
    const t = await ensureTrip();
    const items = t.trip_items ?? [];
    if (items.length >= TRIP_MAX_ITEMS) throw new StoreError(`A plan can hold up to ${TRIP_MAX_ITEMS} stops. Remove some first.`);
    const position = items.filter((x) => x.day === i.day).reduce((m, x) => Math.max(m, x.position), -1) + 1;
    const { data, error } = await sb()
      .from("trip_items")
      .insert({ trip_id: t.id, listing_id: i.listingId, day: i.day, start_time: i.startTime, note: i.note?.trim() ?? "", position })
      .select("*")
      .single<TripItemRow>();
    if (error || !data) throw tripError(error!, "We couldn't add that to your trip. Try again.");
    emit();
    return toTripItem(data);
  },

  async updateTripItem(id, patch) {
    validateTripItem(patch);
    const row: Record<string, unknown> = {};
    if (patch.day !== undefined) row.day = patch.day;
    if (patch.startTime !== undefined) row.start_time = patch.startTime;
    if (patch.note !== undefined) row.note = patch.note.trim();
    if (patch.position !== undefined) row.position = patch.position;
    const { data, error } = await sb().from("trip_items").update(row).eq("id", id).select("id");
    if (error) throw tripError(error, "We couldn't change that stop. Try again.");
    if (!data?.length) throw new StoreError("That stop is no longer in your plan. Refresh the page.");
    emit();
  },

  async removeTripItem(id) {
    const { error } = await sb().from("trip_items").delete().eq("id", id);
    if (error) throw tripError(error, "We couldn't remove that stop. Try again.");
    emit();
  },

  async setTripSharing(on) {
    const t = await myTripRow();
    if (!t) throw new StoreError("Add something to your plan first.");
    const token = on ? t.share_token ?? crypto.randomUUID() : null;
    const { error } = await sb().from("trips").update({ share_token: token }).eq("id", t.id);
    if (error) throw tripError(error, on ? "We couldn't create the link. Try again." : "We couldn't stop sharing. Try again.");
    emit();
    return token;
  },

  async getSharedTrip(token) {
    if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
    const { data, error } = await sb().rpc("get_shared_trip", { token });
    if (error) throw tripError(error, "We couldn't load this plan. Try again.");
    if (!data) return null;
    const r = data as { title: string; start_date: string | null; end_date: string | null; items: (TripItemRow & { listing: ListingRow })[] | null };
    return {
      title: r.title, startDate: r.start_date, endDate: r.end_date,
      items: (r.items ?? []).map((x) => ({ ...toTripItem(x), listing: toListing(x.listing) })),
    };
  },

  async importTrip(guest) {
    const t = await ensureTrip();
    const keep = t.trip_items ?? [];
    const details = validateTrip({ title: t.title, startDate: t.start_date ?? guest.startDate, endDate: t.end_date ?? guest.endDate });
    const add = guest.items.filter((g) => !keep.some((x) => x.listing_id === g.listingId && x.day === g.day));
    if (keep.length + add.length > TRIP_MAX_ITEMS) throw new StoreError(`A plan can hold up to ${TRIP_MAX_ITEMS} stops. Remove some first.`);
    if (details.startDate !== t.start_date || details.endDate !== t.end_date) {
      const { error } = await sb().from("trips").update({ start_date: details.startDate, end_date: details.endDate }).eq("id", t.id);
      if (error) throw tripError(error, "We couldn't save your trip. Try again.");
    }
    if (add.length) {
      // Listings that were deleted since are skipped by the database (foreign key); add one by one so one bad row doesn't drop the rest.
      const rows = add.map((x) => ({ trip_id: t.id, listing_id: x.listingId, day: x.day, start_time: x.startTime, note: x.note, position: x.position }));
      const { error } = await sb().from("trip_items").insert(rows);
      if (error && error.code === "23503") {
        for (const r of rows) await sb().from("trip_items").insert(r);
      } else if (error) {
        throw tripError(error, "We couldn't save your trip. Try again.");
      }
    }
    emit();
  },
};
