/**
 * Shared pieces of the data layer: change notifications, the error type the
 * pages show to people, small localStorage helpers and "Near me" location.
 * Used by both backends (store-local.ts and store-remote.ts).
 */
import { eventEndMs } from "./format";
import type { AdminBooking, AdminListingStatus, AdminStats, AdminUser, Booking, GeoPoint, Listing, ListingType, ModerationResult, OperatorProfile, Role, ScrapeRun, ScrapeSettings, ScrapeSource, User } from "./types";

export class StoreError extends Error {}
/** Sign-up worked, but the person must confirm their email before signing in. */
export class NeedsEmailConfirmation extends StoreError {}

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    return (JSON.parse(raw) as T) ?? fallback;
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
  emit();
}

/* ── Change notifications so React can re-read ────────────────────────────── */
let version = 0;
const listeners = new Set<() => void>();
export function emit() {
  version++;
  listeners.forEach((fn) => fn());
}
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const getVersion = () => version;
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key && e.key.startsWith("ep_")) emit();
  });
}

/* ── Location (kept on this device only, in both backends) ────────────────── */
const POS_KEY = "ep_pos";
export function getSavedPosition(): GeoPoint | null {
  return load<GeoPoint | null>(POS_KEY, null);
}
export function clearPosition() {
  localStorage.removeItem(POS_KEY);
  emit();
}
export function locate(): Promise<GeoPoint> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new StoreError("This browser can't share your location."));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
        save(POS_KEY, pos);
        resolve(pos);
      },
      () => reject(new StoreError("Location is blocked. Allow it in your browser settings to sort by distance.")),
      { timeout: 10000, maximumAge: 5 * 60e3 },
    );
  });
}

/** Events drop off public lists once they end (no end set: 6 hours after the start). */
export const isPastEvent = (l: { type: string; date?: string | null; endsAt?: string | null }, now = Date.now()) =>
  l.type === "event" && !!l.date && eventEndMs(l) < now;

/* ── What each backend provides ───────────────────────────────────────────── */

export type TestAccount = "visitor" | "operator" | "admin";

export interface Backend {
  /** Restore the session before the first render. */
  init(): Promise<void>;
  currentUser(): User | null;
  signIn(email: string, password: string): Promise<User>;
  signUp(input: { name: string; email: string; password: string; consent: boolean }): Promise<User>;
  testSignIn(kind: TestAccount): Promise<User>;
  signOut(): Promise<void>;
  saveOperatorProfile(userId: string, profile: Omit<OperatorProfile, "since">): Promise<User>;
  listOperators(): Promise<User[]>;
  listListings(opts?: { includeHidden?: boolean }): Promise<Listing[]>;
  getListing(id: string): Promise<Listing | null>;
  getOwnListing(id: string, ownerId: string): Promise<Listing | null>;
  saveListing(l: Listing): Promise<Listing>;
  saveListings(list: Listing[]): Promise<void>;
  listMyListings(ownerId: string): Promise<Listing[]>;
  removedIds(): Promise<string[]>;
  /**
   * Take down (hide) or restore. Restoring puts it back where it was before:
   * live only if it was live and still passes the check, otherwise waiting
   * for review or needing fixes. Resolves to the status it now has.
   */
  setTakenDown(id: string, down: boolean): Promise<Listing["status"] | null>;
  /** Admin review of a pending listing: approve makes it live, reject hides it with the reasons. */
  reviewListing(id: string, approve: boolean, fixes?: string[]): Promise<void>;
  createBooking(b: Omit<Booking, "id" | "code" | "at">): Promise<Booking>;
  listMyBookings(userId: string): Promise<Booking[]>;
  /** Operators: bookings people made on this operator's listings, newest first. */
  listBookingsForMyListings(ownerId: string): Promise<Booking[]>;
  /** Visitors cancel their own booking (sets cancelled_at; needs 0011). */
  cancelMyBooking(id: string): Promise<void>;
  /** Places or items already taken on a listing (non-cancelled bookings). Null when it can't be read. */
  bookedCount(listingId: string): Promise<number | null>;
  /** Listings this person saved for later, newest first. Hidden or ended ones are left out. */
  listSaved(userId: string): Promise<Listing[]>;
  /** Save or unsave a listing. Resolves to true when it is now saved. */
  toggleSaved(userId: string, listingId: string): Promise<boolean>;
  isSaved(userId: string, listingId: string): Promise<boolean>;

  /* Admin area. Every one of these is refused unless the signed-in person is an admin. */
  adminStats(): Promise<AdminStats>;
  adminListUsers(): Promise<AdminUser[]>;
  adminSetRole(userId: string, role: Role): Promise<void>;
  /** Admin-made account (signs in straight away with the password the admin set). */
  adminCreateUser(input: { name: string; email: string; password: string; role: Role }): Promise<void>;
  adminSetSuspended(userId: string, suspended: boolean): Promise<void>;
  /** Deletes the account, operator details, bookings and saved list; takes their listings down. */
  adminDeleteUser(userId: string): Promise<void>;
  adminSaveOperator(userId: string, profile: Omit<OperatorProfile, "since">): Promise<void>;
  /** Removes operator status and takes their listings down. */
  adminRevokeOperator(userId: string): Promise<void>;
  adminListBookings(): Promise<AdminBooking[]>;
  adminCancelBooking(id: string): Promise<void>;
  /** Deletes a listing for good (admins, or the operator who owns it). Bookings keep their title and code. */
  deleteListing(id: string): Promise<void>;

  /* Automatic check (the AI check, in the "moderate" Edge Function). Local mode has the rules only. */
  moderationAvailable: boolean;
  /** Runs the server check on a saved listing and sets its status. Throws if the function or the AI service is down. */
  moderateListing(id: string): Promise<ModerationResult>;
  /** The check couldn't run: the listing waits for an admin with that reason. */
  markModerationUnavailable(id: string): Promise<void>;
  /** Admins: take a listing's photo off (e.g. a takedown request). It moves to "Needs a photo". */
  adminRemovePhoto(id: string): Promise<void>;

  /* Scraper control. Local mode can only show the sources: runs need Supabase and the worker. */
  scraperCanRun: boolean;
  scraperSources(): Promise<ScrapeSource[]>;
  scraperSaveSource(s: ScrapeSource, isNew: boolean): Promise<void>;
  scraperDeleteSource(id: string): Promise<void>;
  scraperSettings(): Promise<ScrapeSettings | null>;
  scraperSaveSettings(s: Partial<ScrapeSettings>): Promise<void>;
  /** Newest first, up to 50. */
  scraperRuns(): Promise<ScrapeRun[]>;
  /** Queue a manual run of one source, or all when sourceId is null. */
  scraperRequestRun(sourceId: string | null): Promise<void>;
  scraperCancelRun(id: string): Promise<void>;
  /** A run stuck in "running" (the worker stopped): mark it failed so a new run can start. Needs 0011. */
  scraperFailRun(id: string): Promise<void>;
}

export const MODERATION_DOWN = "Automatic check unavailable";
export const NEEDS_PHOTO_FIX = "Add a photo.";
export const NO_SCRAPER_LOCAL = "This copy of the app isn't connected to the Epiphany database, so the scraper can't run from here. Ask the developer to connect it.";

export const LAST_ADMIN = "This is the last active admin. Make someone else an admin first.";
export const SUSPENDED = "Your account is suspended, so you can't post or book right now. Contact Epiphany if you think this is a mistake.";

/** An empty per-type, per-status table for AdminStats.listings. */
export function emptyListingCounts(): Record<ListingType, Record<AdminListingStatus, number>> {
  const row = () => ({ live: 0, pending: 0, needs_photo: 0, removed: 0, other: 0 });
  return { event: row(), place: row(), item: row() };
}

/** Shared sign-up validation, so both backends give the same messages. */
export function validateSignUp(input: { name: string; email: string; password: string; consent: boolean }) {
  const email = input.email.trim().toLowerCase();
  if (input.name.trim().length < 2) throw new StoreError("Enter your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new StoreError("Enter a valid email address.");
  if (input.password.length < 8) throw new StoreError("Use at least 8 characters for your password.");
  if (!input.consent) throw new StoreError("Tick the box to agree to the privacy policy.");
  return { name: input.name.trim(), email };
}
