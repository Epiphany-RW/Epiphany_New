/**
 * Data layer. Pages import only from here.
 *
 * With VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY set (web/.env.local) the
 * app uses Supabase (store-remote.ts). Without them it falls back to this
 * browser's localStorage (store-local.ts) so it still runs on a fresh
 * checkout; a small notice shows in development when that happens.
 */
import { supabaseConfigured } from "./env";
import { type Backend, StoreError, type TestAccount } from "./store-core";
import { localBackend } from "./store-local";
import type { AdminBooking, AdminStats, AdminUser, Booking, Listing, OperatorProfile, ModerationResult, Role, ScrapeRun, ScrapeSettings, ScrapeSource, User } from "./types";

export { NeedsEmailConfirmation, StoreError, subscribe, getVersion, getSavedPosition, clearPosition, locate } from "./store-core";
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
export const signIn = (email: string, password: string): Promise<User> => backend().signIn(email, password);
export const signUp = (input: { name: string; email: string; password: string; consent: boolean }): Promise<User> => backend().signUp(input);
export const testSignIn = (kind: TestAccount): Promise<User> => backend().testSignIn(kind);
export const signInWithGoogle = async (): Promise<void> => {
  if (!remote) throw new StoreError("Google sign-in isn't set up on this copy of the app.");
  return remote.signInWithGoogle();
};
export const signOut = (): Promise<void> => backend().signOut();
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
