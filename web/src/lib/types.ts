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
  /** Every booking, cancelled ones included. */
  bookingCount: number;
  /** How many of those are cancelled. Undefined from an admin function older than this app. */
  cancelledCount?: number;
  /** They can sign in but have no profiles row (made before the sign-up trigger existed): can't book or post until repaired. */
  profileMissing?: boolean;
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

/* ── Homepage sections (home_sections: 0013) ──────────────────────────────── */
/** featured: the big carousel at the top of the home page. row: a row of cards. */
export type HomeSectionKind = "featured" | "row";
/** pick: the listings an admin chose, in that order. auto: filled from live listings by rule. */
export type HomeSectionMode = "pick" | "auto";
/**
 * soonest: events by start date; places and items keep the default order
 * (nearest first when the visitor shares their location), as the home page
 * always did. newest: most recently added. popular: most viewed in the last
 * 30 days (falls back to newest).
 */
export type HomeSort = "soonest" | "newest" | "popular";
export interface HomeSection {
  id: string;
  position: number;
  enabled: boolean;
  kind: HomeSectionKind;
  title: string;
  subtitle: string | null;
  mode: HomeSectionMode;
  /** pick mode: listing ids in display order, at most 12. */
  listingIds: string[];
  autoType: ListingType | null;
  autoCategory: string | null;
  autoSort: HomeSort;
  /** 1 to 12. */
  maxItems: number;
  updatedAt?: string;
}

/* ── Listing analytics (listing_events: 0013) ─────────────────────────────── */
export type ListingEventKind = "view" | "book_click" | "official_link" | "directions" | "share" | "save" | "contact";
export type DeviceKind = "phone" | "tablet" | "desktop";

/** One listing's numbers for a date range (admins). */
export interface ListingStats {
  id: string;
  title: string;
  type: ListingType;
  views: number;
  /** Distinct browser sessions that viewed or clicked. */
  uniqueVisitors: number;
  signedInVisitors: number;
  bookClicks: number;
  officialLink: number;
  directions: number;
  shares: number;
  saves: number;
  contact: number;
  /** Non-cancelled bookings made in the range. */
  bookings: number;
  /** bookings / uniqueVisitors; null when there were no visitors. */
  conversion: number | null;
}
/** Views and clicks on one Kigali day ("YYYY-MM-DD"). */
/** The whole site over a date range (admins): totals count each visitor once. */
export interface SiteTotals {
  views: number;
  /** Different browsers that viewed or tapped anything. */
  visitors: number;
  /** Of those, browsers seen for the first time in this range. */
  newVisitors: number;
  signedIn: number;
  clicks: number;
  /** Browsers that tapped at least one button. */
  clickers: number;
  bookClicks: number;
  bookClickers: number;
  bookings: number;
  signups: number;
  listingsSeen: number;
}
export interface SiteDay {
  day: string;
  views: number;
  visitors: number;
  clicks: number;
  bookings: number;
  signups: number;
}
export interface SiteAnalytics {
  totals: SiteTotals;
  daily: SiteDay[];
  referrers: { key: string; count: number }[];
  devices: { key: DeviceKind; count: number }[];
  /** Events by kind (view, book_click, share...). */
  kinds: { key: ListingEventKind; count: number }[];
}
export interface ListingDay {
  day: string;
  views: number;
  clicks: number;
}
export interface ListingBreakdown {
  referrers: { key: string; count: number }[];
  devices: { key: DeviceKind; count: number }[];
  /** Distinct sessions with no account. */
  anonymousVisitors: number;
}
/** A signed-in person who viewed or clicked a listing (admins only). */
export interface ListingPerson {
  userId: string;
  name: string;
  email: string;
  counts: Partial<Record<ListingEventKind, number>>;
  lastSeen: string;
}
/** An operator's own listing: counts only, never who. */
export interface OwnerListingStats {
  id: string;
  views: number;
  clicks: number;
}

/* ── My trip (trips, trip_items: 0013) ────────────────────────────────────── */
export interface TripItem {
  id: string;
  listingId: string;
  /** Kigali date "YYYY-MM-DD"; null = an idea, not scheduled yet. */
  day: string | null;
  /** "HH:MM" Kigali time, or null. */
  startTime: string | null;
  /** Up to 200 characters. */
  note: string;
  position: number;
}
export interface Trip {
  id: string;
  title: string;
  /** Arrival, Kigali date "YYYY-MM-DD". */
  startDate: string | null;
  /** Departure, Kigali date "YYYY-MM-DD". */
  endDate: string | null;
  /** Set while a read-only link is shared. */
  shareToken: string | null;
  items: TripItem[];
  createdAt?: string;
  updatedAt?: string;
}
/** A shared plan as anyone with the link sees it: live listings only, no account details. */
export interface SharedTrip {
  title: string;
  startDate: string | null;
  endDate: string | null;
  items: (TripItem & { listing: Listing })[];
}
