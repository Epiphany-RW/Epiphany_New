/**
 * Trip plan helpers: Kigali days, what's on which day, and the warnings the
 * plan shows (never errors: the visitor decides).
 */
import { eventEndMs, fmtDay, fmtLongDay, fmtTime, hasStartTime, kigaliDate, kigaliIso, kigaliTime } from "./format";
import type { Booking, Listing, TripItem } from "./types";

export const KIGALI_TIME_NOTE = "Times are Kigali time (CAT, UTC+2).";

/** "YYYY-MM-DD" plus n days. Noon Kigali time keeps it clear of any midnight edge. */
export function addDays(day: string, n: number): string {
  return kigaliDate(Date.parse(`${day}T12:00:00+02:00`) + n * 864e5);
}

/** Every Kigali day from start to end, both included (empty when either is missing). */
export function daysBetween(start: string | null, end: string | null): string[] {
  if (!start || !end || end < start) return [];
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 366; d = addDays(d, 1)) out.push(d);
  return out;
}

/** "Mon 3 Mar" for a Kigali date. */
export const fmtTripDay = (day: string) => fmtDay(kigaliIso(day, "12:00")!);
/** "Monday 3 March 2027" for a Kigali date. */
export const fmtTripLongDay = (day: string) => fmtLongDay(kigaliIso(day, "12:00")!);

/** The Kigali days an event runs on, first and last. Null for anything else. */
export function eventDays(l: Pick<Listing, "type" | "date" | "endsAt">): { first: string; last: string } | null {
  if (l.type !== "event" || !l.date) return null;
  const first = kigaliDate(l.date);
  if (!l.endsAt) return { first, last: first };
  // An end with no time means "all of that day" (see eventEndMs).
  const last = kigaliDate(eventEndMs(l) - 1);
  return { first, last: last < first ? first : last };
}

/** Where a new stop goes by default: an event on its own (first) day, at its start time. */
export function defaultSlot(l: Listing): { day: string | null; time: string | null } {
  const d = eventDays(l);
  if (!d) return { day: null, time: null };
  return { day: d.first, time: l.date && hasStartTime(l.date) ? kigaliTime(l.date) : null };
}

/** One stop on the plan: a trip item, or a booking shown on its day. */
export interface PlanStop {
  key: string;
  /** Null for a booking that isn't also a trip item. */
  item: TripItem | null;
  listingId: string;
  listing: Listing | null;
  day: string | null;
  time: string | null;
  booking: Booking | null;
}

/**
 * Bookings show on the plan automatically: events on their own date, place
 * visits on the day booked. A trip item for the same listing and day gets the
 * booking attached instead of a second stop.
 */
export function buildStops(items: TripItem[], bookings: Booking[], listings: Map<string, Listing>): PlanStop[] {
  const stops: PlanStop[] = items.map((it) => ({
    key: it.id, item: it, listingId: it.listingId, listing: listings.get(it.listingId) ?? null, day: it.day, time: it.startTime, booking: null,
  }));
  for (const b of bookings) {
    if (b.cancelledAt || !b.listingId || b.type === "item") continue;
    const l = listings.get(b.listingId) ?? null;
    const day = b.type === "place" ? b.day : l ? eventDays(l)?.first ?? null : null;
    if (!day) continue;
    const match = stops.find((s) => s.listingId === b.listingId && s.day === day && !s.booking);
    if (match) {
      match.booking = b;
      continue;
    }
    stops.push({
      key: `booking-${b.id}`, item: null, listingId: b.listingId, listing: l, day,
      time: b.type === "event" && l?.date && hasStartTime(l.date) && kigaliDate(l.date) === day ? kigaliTime(l.date) : null, booking: b,
    });
  }
  return stops;
}

/** A time span on one day, in minutes from midnight. Events with a known end on that day have a length; others are a moment. */
function span(s: PlanStop): { from: number; to: number } | null {
  if (!s.time) return null;
  const [h, m] = s.time.split(":").map(Number);
  const from = h * 60 + m;
  const l = s.listing;
  if (l?.type === "event" && l.date && l.endsAt && hasStartTime(l.endsAt) && kigaliDate(l.endsAt) === s.day && kigaliTime(l.date) === s.time) {
    const [eh, em] = kigaliTime(l.endsAt).split(":").map(Number);
    return { from, to: Math.max(from, eh * 60 + em) };
  }
  return { from, to: from };
}

/** Warnings for one stop (shown beside it). */
export function stopWarnings(s: PlanStop, dayStops: PlanStop[], trip: { startDate: string | null; endDate: string | null }): string[] {
  const out: string[] = [];
  const l = s.listing;
  const ev = l ? eventDays(l) : null;
  if (ev && trip.startDate && trip.endDate && (ev.last < trip.startDate || ev.first > trip.endDate)) {
    out.push(ev.first === ev.last ? `This event is on ${fmtTripDay(ev.first)}, outside your trip dates.` : `This event runs ${fmtTripDay(ev.first)} to ${fmtTripDay(ev.last)}, outside your trip dates.`);
  } else if (ev && s.day && (s.day < ev.first || s.day > ev.last)) {
    out.push(ev.first === ev.last ? `This event is on ${fmtTripDay(ev.first)}, not this day.` : `This event runs ${fmtTripDay(ev.first)} to ${fmtTripDay(ev.last)}, not this day.`);
  }
  if (s.day && trip.startDate && trip.endDate && (s.day < trip.startDate || s.day > trip.endDate) && !out.length) {
    out.push("This day is outside your trip dates.");
  }
  const mine = span(s);
  if (mine) {
    for (const o of dayStops) {
      if (o.key === s.key) continue;
      const other = span(o);
      if (!other) continue;
      // Same start, or one starts while the other is on.
      const overlap = mine.from === other.from || (other.from <= mine.from && mine.from < other.to) || (mine.from <= other.from && other.from < mine.to);
      if (overlap) {
        out.push(`Overlaps with ${o.listing?.title ?? "another stop"} (${o.time}).`);
        break;
      }
    }
  }
  return out;
}

/** Order on a day: timed stops by time, then the rest in the order the visitor set. */
export function sortDay(stops: PlanStop[]): PlanStop[] {
  return [...stops].sort((a, b) => {
    if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
    if (a.time && !b.time) return -1;
    if (!a.time && b.time) return 1;
    return (a.item?.position ?? 1e6) - (b.item?.position ?? 1e6);
  });
}

/** "18:00" from an event's own start, for display. */
export const eventStartText = (l: Listing) => (l.date && hasStartTime(l.date) ? fmtTime(l.date) : null);
