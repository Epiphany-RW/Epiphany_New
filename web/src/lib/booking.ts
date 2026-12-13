import type { Listing } from "./types";

/** Limits match supabase/migrations/0008_booking_links.sql. */
export const BOOKING_URL_MAX = 500;
export const BOOKING_NOTE_MAX = 200;

/** An official booking link: https only, a real host, within the column limit. */
export function isBookingUrl(s: string | null | undefined): s is string {
  if (!s) return false;
  const v = s.trim();
  if (v.length > BOOKING_URL_MAX || !/^https:\/\/[^\s/?#]+\.\S*$/i.test(v)) return false;
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}

/** "visitrwanda.com" for https://www.visitrwanda.com/... ; null when it isn't a usable link. */
export function bookingHost(url: string | null | undefined): string | null {
  if (!isBookingUrl(url)) return null;
  try {
    return new URL(url.trim()).host.replace(/^www\./i, "");
  } catch {
    return null;
  }
}

/** The usable link of a listing, or null. */
export const bookingLinkOf = (l: Pick<Listing, "bookingUrl">) => (isBookingUrl(l.bookingUrl) ? l.bookingUrl.trim() : null);

/** Button text for the official link: events by price, everything else "Book". */
export function bookingLabel(l: Pick<Listing, "type" | "price"> & Partial<Pick<Listing, "bookingNote">>, short = false): string {
  if (l.type === "event") return l.price === 0 ? "Register" : "Get tickets";
  // A free place, or one you apply to visit, isn't "booked": say what the page is for.
  const note = l.bookingNote?.trim() ?? "";
  if (l.type === "place" && FREE_OR_APPLY.test(note)) return short ? "Visit info" : "Visit info on the official site";
  if (l.type === "place" && note && !AHEAD.test(note)) return short ? "Plan visit" : "Plan your visit on the official site";
  return short ? "Book" : "Book on the official site";
}

const FREE_OR_APPLY = /\b(free( entry| entrance| to visit| of charge)?|no (fee|charge)|appl(y|ication)|request (a )?visit|permission)\b/i;

const AHEAD = /\b(in advance|ahead|advance booking|book(ing)? (is )?(required|needed|essential)|must (be )?book|reserv(ation|e)s? (is |are )?(required|needed|essential)|permits?\b|sells? out|limited (places|spaces|tickets))/i;
const NOT_NEEDED = /\b(no (booking|reservation|need)|not (needed|required|necessary)|walk[- ]?ins?|just turn up)\b/i;

/** True when the booking note says people must book before they go. */
export function needsBookingAhead(l: Pick<Listing, "bookingNote">): boolean {
  const n = l.bookingNote?.trim();
  return !!n && AHEAD.test(n) && !NOT_NEEDED.test(n);
}
