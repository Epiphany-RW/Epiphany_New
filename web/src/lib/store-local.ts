/**
 * Local backend: accounts, bookings and posted listings live in this
 * browser's localStorage. Only used when the Supabase keys are missing
 * (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY), so the app still runs on a
 * fresh checkout. Nothing here is shared between devices.
 */
import seedData from "@/data/listings.json";
import { BOOKING_NOTE_MAX, isBookingUrl } from "./booking";
import { PRIVACY_VERSION } from "./constants";
import { checkListing } from "./check";
import { eventEndMs, hasStartTime, kigaliDate, todayKigali } from "./format";
import seedSources from "@/data/scrape-sources.json";
import type { DeviceKind, HomeSection, ListingEventKind, ListingStats, ScrapeSource, Trip } from "./types";
import {
  AccountExists,
  type Backend, CLICK_KINDS, DEFAULT_HOME_SECTIONS, NEEDS_PHOTO_FIX, NO_SCRAPER_LOCAL, emit, emptyListingCounts, isPastEvent, LAST_ADMIN, load, save,
  RESET_LINK_INVALID, StoreError, SUSPENDED, type TestAccount, TRACK_RULES, TRIP_MAX_ITEMS, validateHomeSection, validateNewPassword,
  validateResetEmail, validateSignUp, validateTrip,
} from "./store-core";
import { localTripStore } from "./trip-local";
import type { AdminBooking, AdminListingStatus, Booking, Listing, OperatorProfile, User } from "./types";
import { uid } from "./utils";

const K = {
  users: "ep_users",
  session: "ep_session",
  listings: "ep_listings",
  removed: "ep_removed",
  /** Seed listings an admin deleted for good (the seed file itself can't change). */
  deleted: "ep_deleted",
  bookings: "ep_bookings",
  saved: "ep_saved",
  /** Homepage sections (seeded with DEFAULT_HOME_SECTIONS on first read). */
  home: "ep_home_sections",
  /** Listing views and clicks, newest last (capped). */
  events: "ep_events",
  /** A password reset started in this browser (there's no email locally): email, token, expiry. */
  reset: "ep_password_reset",
} as const;
/** Each signed-in person's trip: ep_trip_u_<user id>. */
const TRIP_PREFIX = "ep_trip_u_";
const EVENTS_KEEP = 5000;

interface EventRow {
  listingId: string;
  kind: ListingEventKind;
  userId: string | null;
  sessionId: string;
  referrer: string | null;
  device: DeviceKind;
  at: string;
}
const KINDS: ListingEventKind[] = ["view", ...CLICK_KINDS];
const DEVICES: DeviceKind[] = ["phone", "tablet", "desktop"];
const allEvents = () => load<EventRow[]>(K.events, []);
const inRange = (fromIso: string, toIso: string) => {
  const a = +new Date(fromIso), b = +new Date(toIso);
  return allEvents().filter((e) => +new Date(e.at) >= a && +new Date(e.at) < b);
};

/** Sections as saved, seeded (without a change notification) the first time. */
function homeRows(): HomeSection[] {
  const saved = load<HomeSection[] | null>(K.home, null);
  if (saved) return [...saved].sort((a, b) => a.position - b.position);
  try {
    localStorage.setItem(K.home, JSON.stringify(DEFAULT_HOME_SECTIONS));
  } catch {
    /* full: show the defaults anyway */
  }
  return DEFAULT_HOME_SECTIONS.map((x) => ({ ...x }));
}

interface SavedRow {
  userId: string;
  listingId: string;
  at: string;
}
const allSaved = () => load<SavedRow[]>(K.saved, []);

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const allUsers = () => load<User[]>(K.users, []);
const me = () => {
  const id = load<string | null>(K.session, null);
  return id ? allUsers().find((u) => u.id === id) ?? null : null;
};
/** Local stand-in for the database's admin checks. */
function requireAdmin(): User {
  const u = me();
  if (!u || u.role !== "admin" || u.suspended) throw new StoreError("Only Epiphany admins can do that.");
  return u;
}
const activeAdmins = (except?: string) => allUsers().filter((u) => u.role === "admin" && !u.suspended && u.id !== except).length;
const posted = () => load<Listing[]>(K.listings, []);
/** Take every listing this person owns down (kept, restorable by an admin). */
function takeDownOwnedBy(userId: string) {
  const ids = posted().filter((l) => l.ownerId === userId).map((l) => l.id);
  save(K.removed, [...new Set([...load<string[]>(K.removed, []), ...ids])]);
}
function putUser(u: User) {
  const all = allUsers().filter((x) => x.id !== u.id);
  all.push(u);
  save(K.users, all);
}

// Seed listings are live unless marked otherwise (imported events wait for review).
const seed = (seedData.listings as unknown as Listing[]).map((l) => ({ ...l, status: l.status ?? ("live" as const) }));
const myTrip = localTripStore(() => {
  const u = me();
  return u ? TRIP_PREFIX + u.id : null;
});
const code = () => "EP-" + Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");

async function listListings(opts: { includeHidden?: boolean } = {}): Promise<Listing[]> {
  const removed = load<string[]>(K.removed, []);
  const posted = load<Listing[]>(K.listings, []);
  // A saved copy (an edit or an admin review) replaces the seed version.
  const ids = new Set(posted.map((l) => l.id));
  const deleted = new Set(load<string[]>(K.deleted, []));
  const all = [...seed.filter((l) => !ids.has(l.id)), ...posted].filter((l) => !deleted.has(l.id));
  if (opts.includeHidden) return all;
  const now = Date.now();
  return all.filter((l) => l.status === "live" && !removed.includes(l.id) && !isPastEvent(l, now));
}

export const localBackend: Backend = {
  async init() {},

  // The account is read from this browser's storage every time, so it's always current.
  refreshAccount: () => Promise.resolve(),
  currentUser() {
    const id = load<string | null>(K.session, null);
    return id ? allUsers().find((u) => u.id === id) ?? null : null;
  },

  async signIn(email, password) {
    const u = allUsers().find((x) => x.email === email.trim().toLowerCase());
    if (!u || !u.pw || u.pw !== (await sha256(password))) {
      throw new StoreError("That email and password don't match an account. Check them or create an account.");
    }
    save(K.session, u.id);
    return u;
  },

  async signUp(input) {
    const { name, email } = validateSignUp(input);
    if (allUsers().some((x) => x.email === email)) throw new StoreError("There's already an account with that email. Sign in instead.");
    const now = new Date().toISOString();
    const u: User = {
      id: uid("u"), name, email, pw: await sha256(input.password), role: "user", operator: null,
      consentAt: now, consentVersion: PRIVACY_VERSION, createdAt: now,
    };
    putUser(u);
    save(K.session, u.id);
    return u;
  },

  /** Test accounts for trying the app without a backend. */
  async testSignIn(kind: TestAccount) {
    const now = new Date().toISOString();
    const base = { pw: "", consentAt: now, consentVersion: PRIVACY_VERSION, createdAt: now, isTest: true };
    const TEST: Record<TestAccount, User> = {
      visitor: { ...base, id: "u-test-visitor", name: "Test Visitor", email: "visitor@test.invalid", role: "user", operator: null },
      operator: {
        ...base, id: "u-test-operator", name: "Test Operator", email: "operator@test.invalid", role: "user",
        operator: { business: "Test Operator Co", kinds: ["event", "place", "item"], phone: "250780000000", whatsapp: "250780000000", merchantCode: "123456", since: now },
      },
      admin: { ...base, id: "u-test-admin", name: "Test Admin", email: "admin@test.invalid", role: "admin", operator: null },
    };
    const existing = allUsers().find((x) => x.id === TEST[kind].id);
    const u = existing ?? TEST[kind];
    if (!existing) putUser(u);
    save(K.session, u.id);
    return u;
  },

  async signOut() {
    localStorage.removeItem(K.session);
    emit();
  },

  // No email in the local store: the reset is kept in this browser for an hour and the page links straight to it.
  async requestPasswordReset(email) {
    const e = validateResetEmail(email);
    const token = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : uid("reset") + uid("");
    save(K.reset, { email: e, token, exp: Date.now() + 3600e3 });
    return { localToken: token };
  },

  async setNewPassword(password, token) {
    validateNewPassword(password);
    const r = load<{ email: string; token: string; exp: number } | null>(K.reset, null);
    const u = r && token && r.token === token && r.exp > Date.now() ? allUsers().find((x) => x.email === r.email) : null;
    if (!u) throw new StoreError(RESET_LINK_INVALID);
    const updated: User = { ...u, pw: await sha256(password) };
    putUser(updated);
    localStorage.removeItem(K.reset);
    save(K.session, u.id);
    return updated;
  },

  async saveOperatorProfile(userId: string, profile: Omit<OperatorProfile, "since">) {
    const u = allUsers().find((x) => x.id === userId);
    if (!u) throw new StoreError("Sign in again to continue.");
    const updated: User = { ...u, operator: { ...profile, since: u.operator?.since ?? new Date().toISOString() } };
    putUser(updated);
    // Keep the operator details shown on this person's listings in step.
    const mine = load<Listing[]>(K.listings, []).map((l) =>
      l.ownerId === userId ? { ...l, operator: { name: profile.business, whatsapp: profile.whatsapp, merchantCode: profile.merchantCode } } : l,
    );
    save(K.listings, mine);
    return updated;
  },

  async listOperators() {
    return allUsers().filter((u) => u.operator);
  },

  listListings,

  async getListing(id) {
    const all = await listListings({ includeHidden: true });
    const l = all.find((x) => x.id === id) ?? null;
    if (!l) return null;
    const removed = load<string[]>(K.removed, []);
    return removed.includes(l.id) ? { ...l, status: "rejected", lastFixes: ["Taken down by Epiphany."] } : l;
  },

  async getOwnListing(id, ownerId) {
    return load<Listing[]>(K.listings, []).find((l) => l.id === id && l.ownerId === ownerId) ?? null;
  },

  async saveListing(l) {
    const u = me();
    if (u?.suspended && u.role !== "admin") throw new StoreError(SUSPENDED);
    // Same rules as the database constraints in 0008_booking_links.sql.
    if (l.bookingUrl?.trim() && !isBookingUrl(l.bookingUrl)) throw new StoreError("The booking link must start with https://.");
    if ((l.bookingNote?.trim().length ?? 0) > BOOKING_NOTE_MAX) throw new StoreError(`The booking note can be at most ${BOOKING_NOTE_MAX} characters.`);
    const all = load<Listing[]>(K.listings, []).filter((x) => x.id !== l.id);
    all.push(l);
    try {
      save(K.listings, all);
    } catch {
      throw new StoreError("There isn't enough space on this device to save that photo. Try a smaller photo.");
    }
    return l;
  },

  async saveListings(list) {
    const ids = new Set(list.map((l) => l.id));
    const all = load<Listing[]>(K.listings, []).filter((x) => !ids.has(x.id));
    try {
      save(K.listings, [...all, ...list]);
    } catch {
      throw new StoreError("There isn't enough space on this device to save these listings.");
    }
  },

  async listMyListings(ownerId) {
    // Taken-down listings show as such to their owner, as in Supabase mode.
    const removed = load<string[]>(K.removed, []);
    return load<Listing[]>(K.listings, [])
      .filter((l) => l.ownerId === ownerId)
      .map((l) => (removed.includes(l.id) ? { ...l, status: "rejected" as const, lastFixes: ["Taken down by Epiphany."] } : l))
      .reverse();
  },

  async removedIds() {
    return load<string[]>(K.removed, []);
  },

  async setTakenDown(id, down) {
    requireAdmin();
    const r = load<string[]>(K.removed, []).filter((x) => x !== id);
    if (down) {
      r.push(id);
      save(K.removed, r);
      return null;
    }
    // The listing keeps its own status while it's down. Restore it to that,
    // but a live one only goes live again if it still passes the check.
    const l = (await listListings({ includeHidden: true })).find((x) => x.id === id);
    save(K.removed, r);
    if (!l) return null;
    if (l.status === "live") {
      const c = checkListing(l);
      if (!c.pass) {
        save(K.listings, [...posted().filter((x) => x.id !== id), { ...l, status: "rejected", lastFixes: c.fixes.map((f) => f.text) }]);
        return "rejected";
      }
    }
    return l.status;
  },

  async reviewListing(id, approve, fixes) {
    const l = (await listListings({ includeHidden: true })).find((x) => x.id === id);
    if (!l) throw new StoreError("That listing no longer exists.");
    const reviewed: Listing = { ...l, status: approve ? "live" : "rejected", lastFixes: approve ? null : fixes?.length ? fixes : ["Rejected in review."] };
    save(K.listings, [...load<Listing[]>(K.listings, []).filter((x) => x.id !== id), reviewed]);
  },

  async createBooking(b) {
    if (me()?.suspended) throw new StoreError(SUSPENDED);
    // Same rules as private.bookings_guard (0001, 0011).
    const l = (await listListings()).find((x) => x.id === b.listingId);
    if (!l) throw new StoreError("This listing isn't taking bookings right now.");
    if (!l.operator) throw new StoreError("This listing doesn't take bookings through Epiphany.");
    if (l.type === "event" && l.date) {
      const end = l.endsAt ? +new Date(l.endsAt) + (hasStartTime(l.endsAt) ? 0 : 864e5) : +new Date(l.date);
      if (end < Date.now()) throw new StoreError("This event has ended, so it isn't taking bookings.");
    }
    if (l.type === "place" && (!b.day || b.day < todayKigali())) throw new StoreError("Choose the day you plan to visit (today or later).");
    const limit = l.type === "event" ? l.capacity : l.type === "item" ? l.stock : null;
    if (limit != null) {
      const taken = load<Booking[]>(K.bookings, []).filter((x) => x.listingId === l.id && !x.cancelledAt).reduce((n, x) => n + x.qty, 0);
      if (taken + b.qty > limit) throw new StoreError(limit - taken <= 0 ? "Sorry, it's sold out." : `Only ${limit - taken} left. Choose fewer.`);
    }
    const booking: Booking = { ...b, id: uid("b"), code: code(), at: new Date().toISOString() };
    save(K.bookings, [...load<Booking[]>(K.bookings, []), booking]);
    return booking;
  },

  async listMyBookings(userId) {
    return load<Booking[]>(K.bookings, []).filter((b) => b.userId === userId).reverse();
  },

  async listBookingsForMyListings(ownerId) {
    const mine = new Set(posted().filter((l) => l.ownerId === ownerId).map((l) => l.id));
    return load<Booking[]>(K.bookings, []).filter((b) => mine.has(b.listingId)).reverse();
  },

  async cancelMyBooking(id) {
    const u = me();
    const all = load<Booking[]>(K.bookings, []);
    const b = all.find((x) => x.id === id);
    if (!u || !b || b.userId !== u.id || b.cancelledAt) throw new StoreError("That booking is already cancelled, or can't be cancelled here. Contact the organiser.");
    save(K.bookings, all.map((x) => (x.id === id ? { ...x, cancelledAt: new Date().toISOString() } : x)));
  },

  async bookedCount(listingId) {
    return load<Booking[]>(K.bookings, []).filter((b) => b.listingId === listingId && !b.cancelledAt).reduce((n, b) => n + b.qty, 0);
  },

  async listSaved(userId) {
    const mine = allSaved().filter((r) => r.userId === userId).sort((a, b) => b.at.localeCompare(a.at));
    const visible = new Map((await listListings()).map((l) => [l.id, l]));
    return mine.map((r) => visible.get(r.listingId)).filter((l): l is Listing => !!l);
  },

  async toggleSaved(userId, listingId) {
    const all = allSaved();
    const was = all.some((r) => r.userId === userId && r.listingId === listingId);
    save(K.saved, was ? all.filter((r) => !(r.userId === userId && r.listingId === listingId)) : [...all, { userId, listingId, at: new Date().toISOString() }]);
    return !was;
  },

  async isSaved(userId, listingId) {
    return allSaved().some((r) => r.userId === userId && r.listingId === listingId);
  },
  /* ── Admin area ─────────────────────────────────────────────────────────── */
  async adminStats() {
    requireAdmin();
    const users = allUsers();
    const all = await listListings({ includeHidden: true });
    const removed = new Set(load<string[]>(K.removed, []));
    const listings = emptyListingCounts();
    for (const l of all) {
      const st: AdminListingStatus = removed.has(l.id) ? "removed" : l.status === "live" ? "live" : l.status === "pending" ? "pending" : l.status === "needs_photo" ? "needs_photo" : "other";
      listings[l.type][st]++;
    }
    const now = Date.now();
    const upcoming = (days: number) =>
      all.filter((l) => l.type === "event" && l.status === "live" && !removed.has(l.id) && l.date && eventEndMs(l) >= now && +new Date(l.date) < now + days * 864e5).length;
    const bookings = load<Booking[]>(K.bookings, []).filter((b) => !b.cancelledAt);
    const scraped = all.filter((l) => l.source === "scraped" && l.createdAt);
    return {
      users: users.length,
      admins: users.filter((u) => u.role === "admin").length,
      suspended: users.filter((u) => u.suspended).length,
      operators: users.filter((u) => u.operator).length,
      listings,
      eventsThisWeek: upcoming(7),
      eventsThisMonth: upcoming(30),
      bookings: bookings.length,
      bookings7d: bookings.filter((b) => +new Date(b.at) >= now - 7 * 864e5).length,
      saved: allSaved().length,
      scraped24h: scraped.filter((l) => +new Date(l.createdAt!) >= now - 864e5).length,
      lastScrapedAt: scraped.map((l) => l.createdAt!).sort().pop() ?? null,
    };
  },

  async adminListUsers() {
    requireAdmin();
    const ls = posted();
    const bs = load<Booking[]>(K.bookings, []);
    return allUsers()
      .map((u) => ({
        ...u,
        listingCount: ls.filter((l) => l.ownerId === u.id).length,
        bookingCount: bs.filter((b) => b.userId === u.id).length,
        cancelledCount: bs.filter((b) => b.userId === u.id && b.cancelledAt).length,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async adminSetRole(userId, role) {
    if (requireAdmin().id === userId) throw new StoreError("You can't change your own role. Ask another admin.");
    const u = allUsers().find((x) => x.id === userId);
    if (!u) throw new StoreError("That account doesn't exist.");
    if (u.role === "admin" && role !== "admin" && !u.suspended && activeAdmins(u.id) === 0) throw new StoreError(LAST_ADMIN);
    putUser({ ...u, role });
    emit();
  },

  async adminCreateUser({ name, email, password, role }) {
    requireAdmin();
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new StoreError("Enter a valid email.");
    if (name.trim().length < 2) throw new StoreError("Enter their name.");
    if (password.length < 8) throw new StoreError("The password needs at least 8 characters.");
    if (allUsers().some((x) => x.email === e)) throw new AccountExists("An account with that email already exists.");
    putUser({
      id: uid("u"), name: name.trim().slice(0, 80), email: e, pw: await sha256(password), role, operator: null,
      consentAt: null, consentVersion: null, createdAt: new Date().toISOString(),
    } as User);
    emit();
  },

  async adminSetSuspended(userId, suspended) {
    const admin = requireAdmin();
    if (suspended && userId === admin.id) throw new StoreError("You can't suspend your own account.");
    const u = allUsers().find((x) => x.id === userId);
    if (!u) throw new StoreError("That account doesn't exist.");
    if (suspended && u.role === "admin" && activeAdmins(u.id) === 0) throw new StoreError(LAST_ADMIN);
    putUser({ ...u, suspended });
    emit();
  },

  async adminRepairProfile() {
    // Accounts and profiles are one record here, so there is never anything to repair.
    requireAdmin();
  },

  async adminDeleteUser(userId) {
    const admin = requireAdmin();
    if (userId === admin.id) throw new StoreError("You can't delete your own account from here.");
    const u = allUsers().find((x) => x.id === userId);
    if (!u) throw new StoreError("That account doesn't exist.");
    if (u.role === "admin" && !u.suspended && activeAdmins(u.id) === 0) throw new StoreError(LAST_ADMIN);
    takeDownOwnedBy(userId);
    save(K.listings, posted().map((l) => (l.ownerId === userId ? { ...l, ownerId: null } : l)));
    save(K.bookings, load<Booking[]>(K.bookings, []).filter((b) => b.userId !== userId));
    save(K.saved, allSaved().filter((r) => r.userId !== userId));
    save(K.users, allUsers().filter((x) => x.id !== userId));
  },

  async adminSaveOperator(userId, profile) {
    requireAdmin();
    const u = allUsers().find((x) => x.id === userId);
    if (!u) throw new StoreError("That account doesn't exist.");
    putUser({ ...u, operator: { ...profile, since: u.operator?.since ?? new Date().toISOString() } });
    save(K.listings, posted().map((l) =>
      l.ownerId === userId ? { ...l, operator: { name: profile.business, whatsapp: profile.whatsapp, merchantCode: profile.merchantCode } } : l,
    ));
  },

  async adminRevokeOperator(userId) {
    requireAdmin();
    const u = allUsers().find((x) => x.id === userId);
    if (!u) throw new StoreError("That account doesn't exist.");
    takeDownOwnedBy(userId);
    putUser({ ...u, operator: null });
    emit();
  },

  async adminListBookings() {
    requireAdmin();
    const all = await listListings({ includeHidden: true });
    const byId = new Map(all.map((l) => [l.id, l]));
    return load<Booking[]>(K.bookings, [])
      .map((b): AdminBooking => ({ ...b, operatorId: byId.get(b.listingId)?.ownerId ?? null, operatorName: byId.get(b.listingId)?.operator?.name ?? null, listingExists: byId.has(b.listingId) }))
      .reverse();
  },

  async adminCancelBooking(id) {
    requireAdmin();
    const all = load<Booking[]>(K.bookings, []);
    if (!all.some((b) => b.id === id)) throw new StoreError("That booking no longer exists.");
    save(K.bookings, all.map((b) => (b.id === id ? { ...b, cancelledAt: new Date().toISOString() } : b)));
  },

  async deleteListing(id) {
    // Admins, or the operator who owns it (not once Epiphany took it down), as in 0001.
    const u = me();
    const own = posted().find((l) => l.id === id && l.ownerId === u?.id);
    if (!(u && u.role === "admin" && !u.suspended) && !(own && !load<string[]>(K.removed, []).includes(id))) {
      throw new StoreError("That listing can't be deleted here. A listing taken down by Epiphany can only be removed by the Epiphany team.");
    }
    save(K.listings, posted().filter((l) => l.id !== id));
    if (seed.some((l) => l.id === id)) save(K.deleted, [...new Set([...load<string[]>(K.deleted, []), id])]);
    save(K.removed, load<string[]>(K.removed, []).filter((x) => x !== id));
    save(K.saved, allSaved().filter((r) => r.listingId !== id));
  },

  // Scraper control: local mode shows the sources from the seed, read-only.
  // Runs need Supabase and the worker on the server, so nothing is faked here.
  scraperCanRun: false,
  async scraperSources() {
    requireAdmin();
    return seedSources as ScrapeSource[];
  },
  async scraperSaveSource() {
    throw new StoreError(NO_SCRAPER_LOCAL);
  },
  async scraperDeleteSource() {
    throw new StoreError(NO_SCRAPER_LOCAL);
  },
  async scraperSettings() {
    requireAdmin();
    return null;
  },
  async scraperSaveSettings() {
    throw new StoreError(NO_SCRAPER_LOCAL);
  },
  async scraperRuns() {
    requireAdmin();
    return [];
  },
  async scraperRequestRun() {
    throw new StoreError(NO_SCRAPER_LOCAL);
  },
  async scraperCancelRun() {
    throw new StoreError(NO_SCRAPER_LOCAL);
  },
  async scraperFailRun() {
    throw new StoreError(NO_SCRAPER_LOCAL);
  },

  // The AI check runs only in the Supabase "moderate" function; here the rules decide alone.
  moderationAvailable: false,
  async moderateListing() {
    throw new StoreError("The automatic check runs once Supabase is connected.");
  },
  async markModerationUnavailable() {},
  async adminRemovePhoto(id) {
    requireAdmin();
    const l = (await listListings({ includeHidden: true })).find((x) => x.id === id);
    if (!l) throw new StoreError("That listing no longer exists.");
    const next: Listing = { ...l, image: null, imageSmall: null, photoCredit: null, imageCandidate: null, status: "needs_photo", lastFixes: [NEEDS_PHOTO_FIX], flags: null };
    save(K.listings, [...load<Listing[]>(K.listings, []).filter((x) => x.id !== id), next]);
  },

  // No server here: the photo stays a link to the source (fine for trying the flow on one browser).
  async adminImportCandidatePhoto(id) {
    requireAdmin();
    const l = (await listListings({ includeHidden: true })).find((x) => x.id === id);
    if (!l?.imageCandidate?.url) throw new StoreError("That listing has no source photo any more.");
    return l.imageCandidate.url;
  },

  /* ── Homepage sections ──────────────────────────────────────────────────── */
  async homeSections() {
    return homeRows().filter((x) => x.enabled);
  },

  async listingPopularity() {
    const since = Date.now() - 30 * 864e5;
    const out: Record<string, number> = {};
    for (const e of allEvents()) if (e.kind === "view" && +new Date(e.at) >= since) out[e.listingId] = (out[e.listingId] ?? 0) + 1;
    return out;
  },

  async adminHomeSections() {
    requireAdmin();
    return homeRows();
  },

  async adminSaveHomeSection(section, isNew) {
    requireAdmin();
    const clean = { ...validateHomeSection(section), updatedAt: new Date().toISOString() };
    const rows = homeRows();
    if (isNew) {
      if (rows.some((x) => x.id === clean.id)) throw new StoreError("That section already exists. Refresh the page.");
      save(K.home, [...rows, { ...clean, position: rows.reduce((m, x) => Math.max(m, x.position), -1) + 1 }]);
    } else {
      if (!rows.some((x) => x.id === clean.id)) throw new StoreError("That section no longer exists. Refresh the page.");
      save(K.home, rows.map((x) => (x.id === clean.id ? { ...clean, position: x.position } : x)));
    }
  },

  async adminDeleteHomeSection(id) {
    requireAdmin();
    save(K.home, homeRows().filter((x) => x.id !== id));
  },

  async adminReorderHomeSections(ids) {
    requireAdmin();
    const pos = new Map(ids.map((id, i) => [id, i]));
    save(K.home, homeRows().map((x) => ({ ...x, position: pos.get(x.id) ?? ids.length + x.position })));
  },

  /* ── Analytics: same rules as public.track_listing_event (0013) ─────────── */
  async trackListingEvent(e) {
    try {
      if (!KINDS.includes(e.kind) || !DEVICES.includes(e.device)) return;
      if (e.sessionId.length < 16 || e.sessionId.length > 64) return;
      const u = me();
      if (u && u.role === "admin" && !u.suspended) return;
      const l = (await listListings()).find((x) => x.id === e.listingId);
      if (!l || (u && l.ownerId === u.id)) return;
      const now = Date.now();
      const all = allEvents();
      const mine = all.filter((x) => x.sessionId === e.sessionId);
      if (mine.filter((x) => now - +new Date(x.at) < 3600e3).length >= TRACK_RULES.perSessionHour) return;
      const same = mine.filter((x) => x.listingId === e.listingId && x.kind === e.kind);
      if (same.some((x) => now - +new Date(x.at) < (e.kind === "view" ? TRACK_RULES.viewDedupeMs : TRACK_RULES.repeatDedupeMs))) return;
      all.push({ listingId: e.listingId, kind: e.kind, userId: u?.id ?? null, sessionId: e.sessionId, referrer: e.referrer?.slice(0, 100) || null, device: e.device, at: new Date(now).toISOString() });
      // No change notification: counting a view must not reload the page's data.
      localStorage.setItem(K.events, JSON.stringify(all.slice(-EVENTS_KEEP)));
    } catch {
      /* never bother the visitor with analytics */
    }
  },

  async adminListingStats(fromIso, toIso) {
    requireAdmin();
    const ev = inRange(fromIso, toIso);
    const a = +new Date(fromIso), b = +new Date(toIso);
    const bookings = load<Booking[]>(K.bookings, []).filter((x) => !x.cancelledAt && +new Date(x.at) >= a && +new Date(x.at) < b);
    const all = await listListings({ includeHidden: true });
    const removed = new Set(load<string[]>(K.removed, []));
    const touched = new Set([...ev.map((e) => e.listingId), ...bookings.map((x) => x.listingId)]);
    return all
      .filter((l) => (l.status === "live" && !removed.has(l.id)) || touched.has(l.id))
      .map((l): ListingStats => {
        const mine = ev.filter((e) => e.listingId === l.id);
        const n = (k: ListingEventKind) => mine.filter((e) => e.kind === k).length;
        const visitors = new Set(mine.map((e) => e.sessionId)).size;
        const booked = bookings.filter((x) => x.listingId === l.id).length;
        return {
          id: l.id, title: l.title, type: l.type, views: n("view"), uniqueVisitors: visitors,
          signedInVisitors: new Set(mine.filter((e) => e.userId).map((e) => e.userId)).size,
          bookClicks: n("book_click"), officialLink: n("official_link"), directions: n("directions"), shares: n("share"), saves: n("save"), contact: n("contact"),
          bookings: booked, conversion: visitors ? booked / visitors : null,
        };
      });
  },

  async adminListingDaily(id, fromIso, toIso) {
    requireAdmin();
    const ev = inRange(fromIso, toIso).filter((e) => e.listingId === id);
    const days: { day: string; views: number; clicks: number }[] = [];
    const last = kigaliDate(+new Date(toIso) - 1);
    for (let d = kigaliDate(fromIso); d <= last; d = kigaliDate(Date.parse(d + "T12:00:00+02:00") + 864e5)) {
      const on = ev.filter((e) => kigaliDate(e.at) === d);
      days.push({ day: d, views: on.filter((e) => e.kind === "view").length, clicks: on.filter((e) => e.kind !== "view").length });
    }
    return days;
  },

  async adminSiteAnalytics(fromIso, toIso) {
    requireAdmin();
    const ev = inRange(fromIso, toIso);
    const a = +new Date(fromIso), b = +new Date(toIso);
    const within = (at: string) => +new Date(at) >= a && +new Date(at) < b;
    const bookings = load<Booking[]>(K.bookings, []).filter((x) => !x.cancelledAt && within(x.at));
    const signups = allUsers().filter((u) => u.createdAt && within(u.createdAt));
    const sessions = (list: EventRow[]) => new Set(list.map((e) => e.sessionId)).size;
    const firstSeen = new Map<string, number>();
    for (const e of allEvents()) firstSeen.set(e.sessionId, Math.min(firstSeen.get(e.sessionId) ?? Infinity, +new Date(e.at)));
    const count = <T extends string>(rows: [T, string][]) => {
      const m = new Map<T, Set<string>>();
      for (const [k, s] of rows) m.set(k, (m.get(k) ?? new Set()).add(s));
      return [...m].map(([key, s]) => ({ key, count: s.size })).sort((x, y) => y.count - x.count);
    };
    const daily = [];
    const last = kigaliDate(b - 1);
    for (let d = kigaliDate(fromIso); d <= last; d = kigaliDate(Date.parse(d + "T12:00:00+02:00") + 864e5)) {
      const on = ev.filter((e) => kigaliDate(e.at) === d);
      daily.push({
        day: d, views: on.filter((e) => e.kind === "view").length, visitors: sessions(on), clicks: on.filter((e) => e.kind !== "view").length,
        bookings: bookings.filter((x) => kigaliDate(x.at) === d).length, signups: signups.filter((u) => kigaliDate(u.createdAt) === d).length,
      });
    }
    const kinds = new Map<ListingEventKind, number>();
    for (const e of ev) kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
    const ids = new Set(ev.map((e) => e.sessionId));
    return {
      totals: {
        views: ev.filter((e) => e.kind === "view").length, visitors: ids.size,
        newVisitors: [...ids].filter((s) => (firstSeen.get(s) ?? 0) >= a).length,
        signedIn: new Set(ev.filter((e) => e.userId).map((e) => e.userId)).size,
        clicks: ev.filter((e) => e.kind !== "view").length, clickers: sessions(ev.filter((e) => e.kind !== "view")),
        bookClicks: ev.filter((e) => e.kind === "book_click").length, bookClickers: sessions(ev.filter((e) => e.kind === "book_click")),
        bookings: bookings.length, signups: signups.length, listingsSeen: new Set(ev.filter((e) => e.kind === "view").map((e) => e.listingId)).size,
      },
      daily,
      referrers: count(ev.map((e) => [e.referrer || "direct", e.sessionId])),
      devices: count(ev.map((e) => [e.device, e.sessionId])),
      kinds: [...kinds].map(([key, n]) => ({ key, count: n })).sort((x, y) => y.count - x.count),
    };
  },

  async adminListingBreakdown(id, fromIso, toIso) {
    requireAdmin();
    const ev = inRange(fromIso, toIso).filter((e) => e.listingId === id);
    const count = <T extends string>(keys: T[]) => {
      const m = new Map<T, number>();
      for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
      return [...m].map(([key, n]) => ({ key, count: n })).sort((x, y) => y.count - x.count);
    };
    return {
      referrers: count(ev.map((e) => e.referrer || "direct")),
      devices: count(ev.map((e) => e.device)),
      anonymousVisitors: new Set(ev.filter((e) => !e.userId).map((e) => e.sessionId)).size,
    };
  },

  async adminListingPeople(id, fromIso, toIso) {
    requireAdmin();
    const ev = inRange(fromIso, toIso).filter((e) => e.listingId === id && e.userId);
    const users = new Map(allUsers().map((u) => [u.id, u]));
    const by = new Map<string, EventRow[]>();
    for (const e of ev) by.set(e.userId!, [...(by.get(e.userId!) ?? []), e]);
    return [...by].map(([userId, rows]) => {
      const counts: Partial<Record<ListingEventKind, number>> = {};
      for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
      return { userId, name: users.get(userId)?.name ?? "Deleted account", email: users.get(userId)?.email ?? "", counts, lastSeen: rows.map((r) => r.at).sort().pop()! };
    }).sort((x, y) => y.lastSeen.localeCompare(x.lastSeen));
  },

  async ownerListingStats(fromIso, toIso) {
    const u = me();
    if (!u) throw new StoreError("Sign in again to continue.");
    const mine = posted().filter((l) => l.ownerId === u.id).map((l) => l.id);
    const ev = inRange(fromIso, toIso);
    return mine.map((id) => {
      const on = ev.filter((e) => e.listingId === id);
      return { id, views: on.filter((e) => e.kind === "view").length, clicks: on.filter((e) => e.kind !== "view").length };
    });
  },

  /* ── My trip (signed in): one plan per account in this browser ──────────── */
  getMyTrip: () => myTrip.getMyTrip(),
  saveTripDetails: (d) => myTrip.saveTripDetails(d),
  addTripItem: (i) => myTrip.addTripItem(i),
  updateTripItem: (id, patch) => myTrip.updateTripItem(id, patch),
  removeTripItem: (id) => myTrip.removeTripItem(id),

  async setTripSharing(on) {
    const t = myTrip.read();
    if (!t) throw new StoreError("Add something to your plan first.");
    const token = on ? t.shareToken ?? crypto.randomUUID() : null;
    myTrip.write({ ...t, shareToken: token });
    return token;
  },

  async getSharedTrip(token) {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(TRIP_PREFIX)) continue;
      const t = load<Trip | null>(key, null);
      if (!t || !t.shareToken || t.shareToken !== token) continue;
      const live = new Map((await listListings()).map((l) => [l.id, l]));
      return {
        title: t.title, startDate: t.startDate, endDate: t.endDate,
        items: t.items.filter((x) => live.has(x.listingId)).map((x) => ({ ...x, listing: live.get(x.listingId)! })),
      };
    }
    return null;
  },

  async importTrip(guest) {
    if (!me()) throw new StoreError("Sign in again to continue.");
    const mine = myTrip.read();
    const details = validateTrip({
      title: mine?.title ?? guest.title,
      startDate: mine?.startDate ?? guest.startDate,
      endDate: mine?.endDate ?? guest.endDate,
    });
    const keep = mine?.items ?? [];
    const add = guest.items.filter((g) => !keep.some((x) => x.listingId === g.listingId && x.day === g.day));
    if (keep.length + add.length > TRIP_MAX_ITEMS) throw new StoreError(`A plan can hold up to ${TRIP_MAX_ITEMS} stops. Remove some first.`);
    const base: Trip = mine ?? { ...guest, id: uid("t"), shareToken: null, items: [] };
    myTrip.write({ ...base, ...details, items: [...keep, ...add.map((x) => ({ ...x, id: uid("ti") }))] });
  },
};
