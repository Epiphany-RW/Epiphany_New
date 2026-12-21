/**
 * Data layer. Pages import only from here.
 *
 * With VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY set (web/.env.local) the
 * app uses Supabase (store-remote.ts). Without them it falls back to this
 * browser's localStorage (store-local.ts) so it still runs on a fresh
 * checkout; a small notice shows in development when that happens.
 */
import { supabaseConfigured } from "./env";
import { type Backend, StoreError, type TestAccount, type TrackInput, type TripStore } from "./store-core";
import { localBackend } from "./store-local";
import { guestTrip, hasGuestTrip } from "./trip-local";
import type {
  AdminBooking, AdminStats, AdminUser, Booking, HomeSection, Listing, ListingBreakdown, ListingDay, ListingPerson, SiteAnalytics, ListingStats, OperatorProfile,
  ModerationResult, OwnerListingStats, Role, ScrapeRun, ScrapeSettings, ScrapeSource, SharedTrip, Trip, TripItem, User,
} from "./types";

export { AccountExists, NeedsEmailConfirmation, PhotoImportUnavailable, StoreError, subscribe, getVersion, getSavedPosition, clearPosition, locate, DEFAULT_HOME_SECTIONS } from "./store-core";
export type { TestAccount } from "./store-core";

// The Supabase client is only downloaded when the keys are set.
type Remote = typeof import("./store-remote");
let remote: Remote | null = null;
let active: Backend | null = supabaseConfigured ? null : localBackend;
const backend = (): Backend => {
  if (!active) throw new StoreError("The app is still starting. Try again in a moment.");
  return active;
};

/** "supabase" when the keys are set, otherwise "local" (this browser only). */
export const backendMode: "supabase" | "local" = supabaseConfigured ? "supabase" : "local";

/** Test logins: always in local mode; in Supabase mode only with VITE_TEST_PASSWORD. */
export const testLoginsAvailable = !supabaseConfigured || !!import.meta.env.VITE_TEST_PASSWORD;

/** "Continue with Google": Supabase mode with VITE_SUPABASE_GOOGLE=1. */
export const googleSignInAvailable = supabaseConfigured && import.meta.env.VITE_SUPABASE_GOOGLE === "1";

/** Restore the signed-in session. main.tsx awaits this before the first render. */
export async function initStore(): Promise<void> {
  if (supabaseConfigured && !remote) {
    remote = await import("./store-remote");
    active = remote.remoteBackend;
  }
  await backend().init();
}

/* ── Accounts ─────────────────────────────────────────────────────────────── */
/** Synchronous read of the signed-in user (restored by initStore). */
export const currentUser = (): User | null => active?.currentUser() ?? null;
/** Pick up changes an admin made to this person's account elsewhere. */
export const refreshAccount = (): Promise<void> => backend().refreshAccount();
export const signIn = (email: string, password: string): Promise<User> => backend().signIn(email, password);
export const signUp = (input: { name: string; email: string; password: string; consent: boolean }): Promise<User> => backend().signUp(input);
export const testSignIn = (kind: TestAccount): Promise<User> => backend().testSignIn(kind);
export const signInWithGoogle = async (): Promise<void> => {
  if (!remote) throw new StoreError("Google sign-in isn't set up on this copy of the app.");
  return remote.signInWithGoogle();
};
export const signOut = (): Promise<void> => backend().signOut();
/** "Forgot password?": the reset link opens /reset-password on this site (public or admin). */
export const requestPasswordReset = (email: string): Promise<{ localToken: string | null }> =>
  backend().requestPasswordReset(email, `${window.location.origin}/reset-password`);
export const setNewPassword = (password: string, token: string | null): Promise<User> => backend().setNewPassword(password, token);
/**
 * Where the reset page stands. Supabase: from the recovery session the email
 * link set up. Local store: a reset token in the link (?token=).
 */
export function passwordRecovery(localToken: string | null): { state: "ready" | "invalid" | "none" } {
  if (remote) return remote.passwordRecovery();
  return { state: localToken ? "ready" : "none" };
}
export const saveOperatorProfile = (userId: string, profile: Omit<OperatorProfile, "since">): Promise<User> =>
  backend().saveOperatorProfile(userId, profile);
export const listOperators = (): Promise<User[]> => backend().listOperators();

/* ── Listings ─────────────────────────────────────────────────────────────── */
export const listListings = (opts: { includeHidden?: boolean } = {}): Promise<Listing[]> => backend().listListings(opts);
export const getListing = (id: string): Promise<Listing | null> => backend().getListing(id);
export const getOwnListing = (id: string, ownerId: string): Promise<Listing | null> => backend().getOwnListing(id, ownerId);
/** Saves a listing. In Supabase mode a data-URL photo is uploaded to Storage first. */
export const saveListing = (l: Listing): Promise<Listing> => backend().saveListing(l);
export const saveListings = (list: Listing[]): Promise<void> => backend().saveListings(list);
export const listMyListings = (ownerId: string): Promise<Listing[]> => backend().listMyListings(ownerId);
export const removedIds = (): Promise<string[]> => backend().removedIds();
export const setTakenDown = (id: string, down: boolean): Promise<Listing["status"] | null> => backend().setTakenDown(id, down);
/** Admins: approve (goes live) or reject a listing that is waiting for review. Run checkListing first. */
export const reviewListing = (id: string, approve: boolean, fixes?: string[]): Promise<void> => backend().reviewListing(id, approve, fixes);

/* ── Bookings ─────────────────────────────────────────────────────────────── */
export const createBooking = (b: Omit<Booking, "id" | "code" | "at">): Promise<Booking> => backend().createBooking(b);
export const listMyBookings = (userId: string): Promise<Booking[]> => backend().listMyBookings(userId);
export const listBookingsForMyListings = (ownerId: string): Promise<Booking[]> => backend().listBookingsForMyListings(ownerId);
export const cancelMyBooking = (id: string): Promise<void> => backend().cancelMyBooking(id);
export const bookedCount = (listingId: string): Promise<number | null> => backend().bookedCount(listingId);

/* ── Saved for later ──────────────────────────────────────────────────────── */
export const listSaved = (userId: string): Promise<Listing[]> => backend().listSaved(userId);
export const toggleSaved = (userId: string, listingId: string): Promise<boolean> => backend().toggleSaved(userId, listingId);
export const isSaved = (userId: string, listingId: string): Promise<boolean> => backend().isSaved(userId, listingId);

/* ── Admin area (refused for anyone who isn't an admin) ───────────────────── */
export const adminStats = (): Promise<AdminStats> => backend().adminStats();
export const adminListUsers = (): Promise<AdminUser[]> => backend().adminListUsers();
export const adminCreateUser = (input: { name: string; email: string; password: string; role: Role }): Promise<void> => backend().adminCreateUser(input);
export const adminSetRole =(userId: string, role: Role): Promise<void> => backend().adminSetRole(userId, role);
export const adminSetSuspended = (userId: string, suspended: boolean): Promise<void> => backend().adminSetSuspended(userId, suspended);
export const adminRepairProfile = (userId: string): Promise<void> => backend().adminRepairProfile(userId);
export const adminDeleteUser = (userId: string): Promise<void> => backend().adminDeleteUser(userId);
export const adminSaveOperator = (userId: string, profile: Omit<OperatorProfile, "since">): Promise<void> => backend().adminSaveOperator(userId, profile);
export const adminRevokeOperator = (userId: string): Promise<void> => backend().adminRevokeOperator(userId);
export const adminListBookings = (): Promise<AdminBooking[]> => backend().adminListBookings();
export const adminCancelBooking = (id: string): Promise<void> => backend().adminCancelBooking(id);
export const deleteListing = (id: string): Promise<void> => backend().deleteListing(id);

/* Scraper control */
export const scraperCanRun = (): boolean => backend().scraperCanRun;
export const scraperSources = (): Promise<ScrapeSource[]> => backend().scraperSources();
export const scraperSaveSource = (src: ScrapeSource, isNew: boolean): Promise<void> => backend().scraperSaveSource(src, isNew);
export const scraperDeleteSource = (id: string): Promise<void> => backend().scraperDeleteSource(id);
export const scraperSettings = (): Promise<ScrapeSettings | null> => backend().scraperSettings();
export const scraperSaveSettings = (patch: Partial<ScrapeSettings>): Promise<void> => backend().scraperSaveSettings(patch);
export const scraperRuns = (): Promise<ScrapeRun[]> => backend().scraperRuns();
export const scraperRequestRun = (sourceId: string | null): Promise<void> => backend().scraperRequestRun(sourceId);
export const scraperCancelRun = (id: string): Promise<void> => backend().scraperCancelRun(id);
export const scraperFailRun = (id: string): Promise<void> => backend().scraperFailRun(id);

/* Automatic check (rules + AI) */
export const moderationAvailable = (): boolean => backend().moderationAvailable;
export const moderateListing = (id: string): Promise<ModerationResult> => backend().moderateListing(id);
export const markModerationUnavailable = (id: string): Promise<void> => backend().markModerationUnavailable(id);
export const adminRemovePhoto = (id: string): Promise<void> => backend().adminRemovePhoto(id);
/** Server copy of a listing's source photo into our storage; returns its URL. Use useCandidatePhoto() rather than this directly. */
export const adminImportCandidatePhoto = (id: string): Promise<string> => backend().adminImportCandidatePhoto(id);

/* ── Homepage sections ────────────────────────────────────────────────────── */
export const homeSections = (): Promise<HomeSection[]> => backend().homeSections();
export const listingPopularity = (): Promise<Record<string, number>> => backend().listingPopularity();
export const adminHomeSections = (): Promise<HomeSection[]> => backend().adminHomeSections();
export const adminSaveHomeSection = (s: HomeSection, isNew: boolean): Promise<void> => backend().adminSaveHomeSection(s, isNew);
export const adminDeleteHomeSection = (id: string): Promise<void> => backend().adminDeleteHomeSection(id);
export const adminReorderHomeSections = (ids: string[]): Promise<void> => backend().adminReorderHomeSections(ids);

/* ── Listing analytics ────────────────────────────────────────────────────── */
/** Use track() from lib/analytics.ts, which fills in the session, referrer and device. Never throws. */
export const trackListingEvent = (e: TrackInput): Promise<void> => (active ? active.trackListingEvent(e) : Promise.resolve());
export const adminListingStats = (fromIso: string, toIso: string): Promise<ListingStats[]> => backend().adminListingStats(fromIso, toIso);
export const adminSiteAnalytics = (fromIso: string, toIso: string): Promise<SiteAnalytics> => backend().adminSiteAnalytics(fromIso, toIso);
export const adminListingDaily = (id: string, fromIso: string, toIso: string): Promise<ListingDay[]> => backend().adminListingDaily(id, fromIso, toIso);
export const adminListingBreakdown = (id: string, fromIso: string, toIso: string): Promise<ListingBreakdown> => backend().adminListingBreakdown(id, fromIso, toIso);
export const adminListingPeople = (id: string, fromIso: string, toIso: string): Promise<ListingPerson[]> => backend().adminListingPeople(id, fromIso, toIso);
export const ownerListingStats = (fromIso: string, toIso: string): Promise<OwnerListingStats[]> => backend().ownerListingStats(fromIso, toIso);

/* ── My trip ──────────────────────────────────────────────────────────────── */
/** Signed in: the account's trip. Signed out: the plan kept in this browser. */
const trips = (): TripStore => (currentUser() ? backend() : guestTrip);
export const getMyTrip = (): Promise<Trip | null> => trips().getMyTrip();
export const saveTripDetails = (d: { title: string; startDate: string | null; endDate: string | null }): Promise<Trip> => trips().saveTripDetails(d);
export const updateTripItem = (id: string, patch: Partial<Pick<TripItem, "day" | "startTime" | "note" | "position">>): Promise<void> => trips().updateTripItem(id, patch);
export const removeTripItem = (id: string): Promise<void> => trips().removeTripItem(id);
/**
 * Add a listing to the plan on a day (null: the ideas tray). Already an idea
 * and now given a day: it moves rather than appearing twice. Already on that
 * day: nothing changes. Resolves to what happened, for the confirmation.
 */
export async function addToTrip(listingId: string, day: string | null, startTime: string | null = null): Promise<"added" | "moved" | "already"> {
  const t = await trips().getMyTrip();
  const same = t?.items.filter((x) => x.listingId === listingId) ?? [];
  if (same.some((x) => x.day === day)) return "already";
  const idea = same.find((x) => x.day === null);
  if (idea && day) {
    const position = (t?.items.filter((x) => x.day === day) ?? []).reduce((m, x) => Math.max(m, x.position), -1) + 1;
    await trips().updateTripItem(idea.id, { day, startTime: startTime ?? idea.startTime, position });
    return "moved";
  }
  await trips().addTripItem({ listingId, day, startTime });
  return "added";
}
/** Signed in only: turn the read-only link on or off. */
export const setTripSharing = (on: boolean): Promise<string | null> => backend().setTripSharing(on);
export const getSharedTrip = (token: string): Promise<SharedTrip | null> => backend().getSharedTrip(token);
/** A plan made while signed out is waiting to be saved to the account. */
export const guestTripWaiting = (): boolean => hasGuestTrip();
/** Save the signed-out plan into the account, then clear it from this browser. */
export async function importGuestTrip(): Promise<void> {
  const t = guestTrip.read();
  if (!t) return;
  await backend().importTrip(t);
  guestTrip.write(null);
}
/** Throw the signed-out plan away (after saving it, or when the person says no). */
export const discardGuestTrip = (): void => guestTrip.write(null);
