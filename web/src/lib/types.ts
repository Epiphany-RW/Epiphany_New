export type ListingType = "event" | "place" | "item";
/** "pending": imported (scraper) and waiting for an admin to review. Never shown publicly. */
/** pending: waiting for an admin (the AI check flagged it). needs_photo: found by the scraper with no image at all. */
export type ListingStatus = "live" | "pending" | "rejected" | "needs_photo";
export type ListingSource = "admin" | "operator" | "scraped";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ListingLocation {
  name: string;
  lat?: number | null;
  lng?: number | null;
}

export interface PhotoCredit {
  author: string;
  license: string;
  /** Null for public-domain photos. */
  licenseUrl: string | null;
  sourceUrl: string;
}

/** What a listing shows about the operator who posted it. */
export interface ListingOperator {
  name: string;
  whatsapp: string | null;
  merchantCode: string | null;
}

export interface Listing {
  id: string;
  type: ListingType;
  category: string;
  title: string;
  description: string;
  /** Full size photo (URL or data URL). */
  image: string | null;
  /** Optional smaller copy for cards. */
  imageSmall?: string | null;
  location: ListingLocation | null;
  /** RWF. 0 means free, null means not stated. */
  price: number | null;
  /** Event: ISO start date and time. */
  date?: string | null;
  /** Event: ISO end, for events that run longer than an evening (e.g. a 9-day race). Optional. */
  endsAt?: string | null;
  /** Event: number of places, null when unlimited. */
  capacity?: number | null;
  /** Place: opening hours, free text such as "Mon to Sat, 8:00 to 17:00". */
  hours?: string | null;
  /** Place: one of PRICE_RANGES. */
  priceRange?: string | null;
  /** Item: how many are available. */
  stock?: number | null;
  /** Item: fulfilment options. */
  delivery?: boolean;
  pickup?: boolean;
  operator: ListingOperator | null;
  ownerId?: string | null;
  source: ListingSource;
  sourceName?: string | null;
  sourceUrl?: string | null;
  /**
   * Official page to book, buy tickets or register (https only). For places
   * that need booking ahead (gorilla permits, canopy walk) and events that
   * sell tickets elsewhere. Undefined: not loaded / not sent (before 0008).
   */
  bookingUrl?: string | null;
  /** Short guidance, e.g. "Permits must be booked in advance". Max 200 characters. */
  bookingNote?: string | null;
  photoCredit?: PhotoCredit | null;
  /**
   * Scraped events: a photo the source used, kept as a link for the admin
   * only. It belongs to someone else, so it is never shown publicly until
   * permission is given and it is added as the real image.
   */
  imageCandidate?: { url: string; owner: string } | null;
  status: ListingStatus;
  lastFixes?: string[] | null;
  /** Why the automatic check (AI) sent it to an admin. */
  flags?: string[] | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface OperatorProfile {
  business: string;
  kinds: ListingType[];
  /** International format without +, e.g. 250780000000. */
  phone: string;
  whatsapp: string | null;
  merchantCode: string | null;
  since: string;
}

export type Role = "user" | "admin";

export interface User {
  id: string;
  name: string;
  email: string;
  /** SHA-256 of the password. Empty for test accounts. */
  pw: string;
  role: Role;
  operator: OperatorProfile | null;
  consentAt: string | null;
  consentVersion: string | null;
  createdAt: string;
  isTest?: boolean;
  /** Suspended by an admin: can sign in and browse, but not post or book. */
  suspended?: boolean;
}

export interface Booking {
  id: string;
  code: string;
  userId: string;
  listingId: string;
  title: string;
  type: ListingType;
  name: string;
  qty: number;
  /** Place visits: the day planned, YYYY-MM-DD. */
  day: string | null;
  /** Items: delivery or pickup. */
  fulfilment: "delivery" | "pickup" | null;
  note: string;
  total: number | null;
  at: string;
  /** Set when an admin cancelled the booking. */
  cancelledAt?: string | null;
}

/* ── Admin area ───────────────────────────────────────────────────────────── */

/** An account as the admin users list shows it. */
export interface AdminUser extends User {
  /** From Supabase Auth; undefined when the admin Edge Function isn't deployed (and in local mode). */
  lastSignInAt?: string | null;
  listingCount: number;
  bookingCount: number;
}

/** A booking plus who runs the listing, for the admin bookings list. */
export interface AdminBooking extends Booking {
  operatorId: string | null;
  operatorName: string | null;
  /** False once the listing was deleted (the booking keeps its title and code). */
  listingExists: boolean;
}

export type AdminListingStatus = "live" | "pending" | "needs_photo" | "removed" | "other";

export interface AdminStats {
  users: number;
  admins: number;
  suspended: number;
  operators: number;
  /** Count per type and status, e.g. listings.event.live. */
  listings: Record<ListingType, Record<AdminListingStatus, number>>;
  eventsThisWeek: number;
  eventsThisMonth: number;
  bookings: number;
  bookings7d: number;
  saved: number;
  scraped24h: number;
  lastScrapedAt: string | null;
  /** From scrape_runs (0006), when available. */
  lastRun?: { at: string; status: ScrapeRunStatus } | null;
}

/** What the automatic check decided after a save. */
export interface ModerationResult {
  status: ListingStatus;
  fixes: string[];
  reasons: string[];
}

/* ── Scraper control (scrape_sources, scrape_settings, scrape_runs: 0006) ── */
export type ScrapeKind = "event" | "place" | "item" | "mixed";
export interface ScrapeSource {
  id: string;
  name: string;
  url: string;
  kind: ScrapeKind;
  enabled: boolean;
  /** Show the source's own photos (only where the owner promotes itself). */
  imagesAllowed: boolean;
  /** How many linked pages to follow from this page. */
  followLinks: number;
  notes: string | null;
  createdAt?: string;
  updatedAt?: string;
}
export interface ScrapeSettings {
  intervalHours: number;
  autoLive: boolean;
  provider: string;
  model: string;
  paused: boolean;
  updatedAt?: string;
}
export type ScrapeRunStatus = "queued" | "running" | "ok" | "failed" | "cancelled";
export interface ScrapeRun {
  id: string;
  trigger: "manual" | "schedule";
  sourceId: string | null;
  requestedBy: string | null;
  requestedByName?: string | null;
  requestedAt: string;
  status: ScrapeRunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  pages: number | null;
  found: number | null;
  live: number | null;
  pending: number | null;
  updated: number | null;
  failedSources: number | null;
  summary: string | null;
  error: string | null;
  log: unknown;
}
