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

/**
 * Button text for the official link. With `host` it names the site:
 * "Book on kgm.rw" when people must book, "Official site: irembo.gov.rw" for a
 * free place or one you apply to visit, "Get tickets on ticqet.rw" for events.
 * short: the phone bar's one-word version.
 */
export function bookingLabel(l: Pick<Listing, "type" | "price"> & Partial<Pick<Listing, "bookingNote">>, short = false, host?: string | null): string {
  const on = (verb: string) => (host ? `${verb} on ${host}` : `${verb} on the official site`);
  if (l.type === "event") {
    const verb = l.price === 0 ? "Register" : "Get tickets";
    return short ? verb : on(verb);
  }
  const note = l.bookingNote?.trim() ?? "";
  if (l.type === "place" && !needsBookingAhead(l) && note) {
    // A free place, or one you apply to visit, isn't "booked": point at the site itself.
    if (FREE_OR_APPLY.test(note)) return short ? "Official site" : host ? `Official site: ${host}` : "Official site";
    return short ? "Plan visit" : on("Plan your visit");
  }
  return short ? "Book" : on("Book");
}

/** Free to visit: the price range says so, or the booking note starts with "Free". */
export function isFreeEntry(l: Pick<Listing, "type" | "price"> & Partial<Pick<Listing, "priceRange" | "bookingNote">>): boolean {
  if (l.price === 0) return true;
  if (l.type !== "place") return false;
  if (/^free\b/i.test(l.priceRange?.trim() ?? "")) return true;
  return /^\s*free\b|\bfree (entry|entrance|of charge|to visit)\b/i.test(l.bookingNote ?? "");
}

/** Short line for the facts grid; the full booking note shows once, in the booking area. */
export function bookingFact(l: Pick<Listing, "type" | "price"> & Partial<Pick<Listing, "bookingNote">>, hasLink: boolean): string | null {
  const note = l.bookingNote?.trim() ?? "";
  if (needsBookingAhead(l)) return "Book ahead";
  if (l.type === "place" && /\bappl(y|ication)\b/i.test(note)) return "Apply before you visit";
  if (l.type === "event" && hasLink) return l.price === 0 ? "Register online" : "Tickets sold online";
  if (l.type !== "event" && hasLink && !FREE_OR_APPLY.test(note)) return "Book online";
  return null;
}

const FREE_OR_APPLY = /\b(free( entry| entrance| to visit| of charge)?|no (fee|charge)|appl(y|ication)|request (a )?visit|permission)\b/i;

const AHEAD = /\b(in advance|ahead|advance booking|book(ing)? (is )?(required|needed|essential)|must (be )?book|reserv(ation|e)s? (is |are )?(required|needed|essential)|permits?\b|sells? out|limited (places|spaces|tickets))/i;
const NOT_NEEDED = /\b(no (booking|reservation|need)|not (needed|required|necessary)|walk[- ]?ins?|just turn up)\b/i;

/** True when the booking note says people must book before they go. */
export function needsBookingAhead(l: Pick<Listing, "bookingNote">): boolean {
  const n = l.bookingNote?.trim();
  return !!n && AHEAD.test(n) && !NOT_NEEDED.test(n);
}
