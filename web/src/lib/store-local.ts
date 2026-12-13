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
import { eventEndMs, hasStartTime, todayKigali } from "./format";
import seedSources from "@/data/scrape-sources.json";
import type { ScrapeSource } from "./types";
import { type Backend, NEEDS_PHOTO_FIX, NO_SCRAPER_LOCAL, emit, emptyListingCounts, isPastEvent, LAST_ADMIN, load, save, StoreError, SUSPENDED, type TestAccount, validateSignUp } from "./store-core";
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
} as const;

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
    if (allUsers().some((x) => x.email === e)) throw new StoreError("An account with that email already exists.");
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
};
