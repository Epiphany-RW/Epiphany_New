/**
 * Shared pieces of the data layer: change notifications, the error type the
 * pages show to people, small localStorage helpers and "Near me" location.
 * Used by both backends (store-local.ts and store-remote.ts).
 */
import { eventEndMs } from "./format";
import type {
  SiteAnalytics,
  AdminBooking, AdminListingStatus, AdminStats, AdminUser, Booking, DeviceKind, GeoPoint, HomeSection, Listing, ListingBreakdown, ListingDay,
  ListingEventKind, ListingPerson, ListingStats, ListingType, ModerationResult, OperatorProfile, OwnerListingStats, Role, ScrapeRun, ScrapeSettings,
  ScrapeSource, SharedTrip, Trip, TripItem, User,
} from "./types";

export class StoreError extends Error {}
/** Sign-up worked, but the person must confirm their email before signing in. */
export class NeedsEmailConfirmation extends StoreError {}
/** The server can't copy a photo from another site (the admin function isn't deployed, or is an older version). */
export class PhotoImportUnavailable extends StoreError {}
/** Creating an account failed because the email already has one. */
export class AccountExists extends StoreError {}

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

/** Events drop off public lists once they end (no end set: 6 hours after the start, or the end of that day for "Time TBA"). */
export const isPastEvent = (l: { type: string; date?: string | null; endsAt?: string | null }, now = Date.now()) =>
  l.type === "event" && !!l.date && eventEndMs(l) < now;

/* ── What each backend provides ───────────────────────────────────────────── */

export type TestAccount = "visitor" | "operator" | "admin";

/** One view or click on a listing, as the browser reports it (lib/analytics.ts). */
export interface TrackInput {
  listingId: string;
  kind: ListingEventKind;
  /** Random id kept in this browser (16 to 64 characters). */
  sessionId: string;
  /** Where the visit came from: "whatsapp", "google", "direct", a host... */
  referrer: string | null;
  device: DeviceKind;
}

/**
 * A trip plan. Signed-out visitors keep one in this browser (trip-local.ts);
 * signed-in people keep it in their account (the backends below). One trip
 * per person in the app; the database allows more.
 */
export interface TripStore {
  /** The person's trip with its items, or null before they start one. */
  getMyTrip(): Promise<Trip | null>;
  /** Name and dates; creates the trip if there isn't one yet. Run validateTrip first. */
  saveTripDetails(d: { title: string; startDate: string | null; endDate: string | null }): Promise<Trip>;
  /** Adds at the end of that day (or of the ideas); creates the trip if needed. */
  addTripItem(i: { listingId: string; day: string | null; startTime: string | null; note?: string }): Promise<TripItem>;
  updateTripItem(id: string, patch: Partial<Pick<TripItem, "day" | "startTime" | "note" | "position">>): Promise<void>;
  removeTripItem(id: string): Promise<void>;
}

export interface Backend extends TripStore {
  /** Restore the session before the first render. */
  init(): Promise<void>;
  currentUser(): User | null;
  /** Re-read the signed-in person's own account (role, operator details, suspended); notifies only when it changed. */
  refreshAccount(): Promise<void>;
  signIn(email: string, password: string): Promise<User>;
  signUp(input: { name: string; email: string; password: string; consent: boolean }): Promise<User>;
  testSignIn(kind: TestAccount): Promise<User>;
  signOut(): Promise<void>;
  /**
   * "Forgot password": Supabase emails a reset link that opens `redirectTo`.
   * The local store has no email, so it starts a reset kept in this browser
   * and returns its token. Never says whether the email has an account.
   */
  requestPasswordReset(email: string, redirectTo: string): Promise<{ localToken: string | null }>;
  /** Set a new password from a reset link (Supabase's recovery session, or the local `token`), then sign in. */
  setNewPassword(password: string, token: string | null): Promise<User>;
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
  /** Creates the missing profile of an account that has none (always a regular user). Never changes an existing one. */
  adminRepairProfile(userId: string): Promise<void>;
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
  /**
   * Admins: copy the listing's imageCandidate photo into our own photo storage
   * on the server (for when the browser can't fetch it). Returns the public URL.
   * Doesn't change the listing. Throws PhotoImportUnavailable without the server function.
   */
  adminImportCandidatePhoto(id: string): Promise<string>;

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

  /* Homepage sections (0013). Public read of enabled ones; admins change them. */
  /** Enabled sections in order. Throws when they can't be read; the home page then shows DEFAULT_HOME_SECTIONS. */
  homeSections(): Promise<HomeSection[]>;
  /** Views per live listing over the last 30 days, for "Most popular". Empty when unknown. */
  listingPopularity(): Promise<Record<string, number>>;
  adminHomeSections(): Promise<HomeSection[]>;
  adminSaveHomeSection(s: HomeSection, isNew: boolean): Promise<void>;
  adminDeleteHomeSection(id: string): Promise<void>;
  /** Saves the order: ids[0] gets position 0, ids[1] position 1, and so on. */
  adminReorderHomeSections(ids: string[]): Promise<void>;

  /* Listing analytics (0013). */
  /** Records a view or click. Never throws: a refused or failed event is dropped quietly. */
  trackListingEvent(e: TrackInput): Promise<void>;
  /** Admins: per listing, between two ISO instants. */
  adminListingStats(fromIso: string, toIso: string): Promise<ListingStats[]>;
  adminListingDaily(id: string, fromIso: string, toIso: string): Promise<ListingDay[]>;
  /** Admins: the whole site between two ISO instants (0014). */
  adminSiteAnalytics(fromIso: string, toIso: string): Promise<SiteAnalytics>;
  adminListingBreakdown(id: string, fromIso: string, toIso: string): Promise<ListingBreakdown>;
  adminListingPeople(id: string, fromIso: string, toIso: string): Promise<ListingPerson[]>;
  /** Operators: views and clicks on their own listings (counts only). */
  ownerListingStats(fromIso: string, toIso: string): Promise<OwnerListingStats[]>;

  /* My trip, signed in (0013). The TripStore methods above work on the signed-in person's trip. */
  /** Turn the read-only link on (resolves to its token) or off (null). */
  setTripSharing(on: boolean): Promise<string | null>;
  /** A shared plan by its link token; null when the link was turned off or never existed. */
  getSharedTrip(token: string): Promise<SharedTrip | null>;
  /** Copies a plan made while signed out into the account (merged into an existing trip). */
  importTrip(trip: Trip): Promise<void>;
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
/** The rules for a new password (sign-up and reset). */
export function validateNewPassword(password: string) {
  if (password.length < 8) throw new StoreError("Use at least 8 characters for your password.");
  if (password.length > 72) throw new StoreError("Use at most 72 characters for your password.");
}

/** Email for a reset request: a friendly error for a typo, nothing about whether it has an account. */
export function validateResetEmail(email: string): string {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new StoreError("Enter a valid email address.");
  return e;
}

/** Shown when a reset link can't be used: expired, used already, or opened without one. */
export const RESET_LINK_INVALID = "This reset link has expired or was already used. Ask for a new one.";

export function validateSignUp(input: { name: string; email: string; password: string; consent: boolean }) {
  const email = input.email.trim().toLowerCase();
  if (input.name.trim().length < 2) throw new StoreError("Enter your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new StoreError("Enter a valid email address.");
  if (input.password.length < 8) throw new StoreError("Use at least 8 characters for your password.");
  if (!input.consent) throw new StoreError("Tick the box to agree to the privacy policy.");
  return { name: input.name.trim(), email };
}

/* ── Homepage sections ────────────────────────────────────────────────────── */

/**
 * The home page as it was before admins could edit it: three automatic rows.
 * Shown when the home_sections table can't be read (before 0013 is run), and
 * the same rows 0013 seeds, so nothing changes until an admin edits them.
 */
export const DEFAULT_HOME_SECTIONS: HomeSection[] = [
  { id: "default-events", position: 0, enabled: true, kind: "row", title: "Happening soon", subtitle: null, mode: "auto", listingIds: [], autoType: "event", autoCategory: null, autoSort: "soonest", maxItems: 10 },
  { id: "default-places", position: 1, enabled: true, kind: "row", title: "Places to go", subtitle: null, mode: "auto", listingIds: [], autoType: "place", autoCategory: null, autoSort: "soonest", maxItems: 10 },
  { id: "default-items", position: 2, enabled: true, kind: "row", title: "Things to buy", subtitle: null, mode: "auto", listingIds: [], autoType: "item", autoCategory: null, autoSort: "soonest", maxItems: 10 },
];

export const HOME_PICK_MAX = 12;

/** Same limits as the home_sections constraints in 0013, so both backends give the same messages. */
export function validateHomeSection(s: HomeSection): HomeSection {
  const title = s.title.trim();
  const subtitle = s.subtitle?.trim() || null;
  if (title.length < 1 || title.length > 80) throw new StoreError("Give the section a title of up to 80 characters.");
  if (subtitle && subtitle.length > 140) throw new StoreError("Keep the subtitle to 140 characters or fewer.");
  if (!Number.isInteger(s.maxItems) || s.maxItems < 1 || s.maxItems > HOME_PICK_MAX) throw new StoreError(`Show between 1 and ${HOME_PICK_MAX} listings.`);
  const ids = [...new Set(s.listingIds)];
  if (ids.length > HOME_PICK_MAX) throw new StoreError(`A section can hold up to ${HOME_PICK_MAX} picked listings.`);
  if (s.mode === "pick" && ids.length === 0 && s.enabled) throw new StoreError("Pick at least one listing, or switch the section off.");
  return {
    ...s,
    title,
    subtitle,
    listingIds: ids,
    autoType: s.mode === "auto" ? s.autoType : null,
    autoCategory: s.mode === "auto" && s.autoType ? s.autoCategory?.trim() || null : null,
  };
}

/* ── Analytics ────────────────────────────────────────────────────────────── */

/** The rules private.track_listing_event applies (0013); the local backend applies the same. */
export const TRACK_RULES = {
  /** A second view of the same listing from the same browser within this time isn't counted. */
  viewDedupeMs: 30 * 60e3,
  /** Any repeat of the same kind on the same listing within this time isn't counted (double taps). */
  repeatDedupeMs: 10e3,
  /** At most this many events per browser session per hour. */
  perSessionHour: 300,
} as const;

/** Every kind except a view counts as a click. */
export const CLICK_KINDS: ListingEventKind[] = ["book_click", "official_link", "directions", "share", "save", "contact"];

/* ── My trip ──────────────────────────────────────────────────────────────── */

export const TRIP_DEFAULT_TITLE = "My trip to Rwanda";
export const TRIP_MAX_DAYS = 60;
export const TRIP_NOTE_MAX = 200;
export const TRIP_MAX_ITEMS = 200;

/** Same rules as the trips constraints in 0013. Returns the cleaned values. */
export function validateTrip(d: { title: string; startDate: string | null; endDate: string | null }) {
  const title = d.title.trim() || TRIP_DEFAULT_TITLE;
  if (title.length > 80) throw new StoreError("Keep the trip name to 80 characters or fewer.");
  const date = /^\d{4}-\d{2}-\d{2}$/;
  const startDate = d.startDate || null;
  const endDate = d.endDate || null;
  if ((startDate && !date.test(startDate)) || (endDate && !date.test(endDate))) throw new StoreError("Enter the dates as day, month and year.");
  if (startDate && endDate) {
    if (endDate < startDate) throw new StoreError("Your departure date is before your arrival date.");
    if ((Date.parse(endDate) - Date.parse(startDate)) / 864e5 + 1 > TRIP_MAX_DAYS) throw new StoreError(`A plan can cover up to ${TRIP_MAX_DAYS} days.`);
  }
  return { title, startDate, endDate };
}

export function validateTripItem(i: { startTime?: string | null; note?: string; day?: string | null }) {
  if (i.note != null && i.note.trim().length > TRIP_NOTE_MAX) throw new StoreError(`Keep the note to ${TRIP_NOTE_MAX} characters or fewer.`);
  if (i.startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.startTime)) throw new StoreError("Enter the time as hours and minutes.");
  if (i.day && !/^\d{4}-\d{2}-\d{2}$/.test(i.day)) throw new StoreError("Choose a day from the list.");
}
