import type { GeoPoint } from "./types";

export const fmtRwf = (n: number) => "RWF " + Math.round(n).toLocaleString("en-US");

export function fmtPrice(p: number | null | undefined): string {
  if (p === 0) return "Free";
  if (p == null) return "";
  return fmtRwf(p);
}

export const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const fmtLongDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/**
 * Imported events whose start time isn't announced are stored at midnight
 * Kigali time (UTC+2, no daylight saving). Show "Time TBA" for those.
 */
export const hasStartTime = (iso: string) => {
  const d = new Date(iso);
  return (d.getUTCHours() + 2) % 24 !== 0 || d.getUTCMinutes() !== 0;
};
export const fmtStart = (iso: string) => (hasStartTime(iso) ? fmtTime(iso) : "Time TBA");
/**
 * When an event is over, in ms. With an end: that end (an end with no time
 * means "all of that day"). Without one: 6 hours after the start.
 */
export function eventEndMs(l: { date?: string | null; endsAt?: string | null }): number {
  if (l.endsAt) return +new Date(l.endsAt) + (hasStartTime(l.endsAt) ? 0 : 864e5);
  return l.date ? +new Date(l.date) + 6 * 3600e3 : 0;
}
const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();
/** Runs over more than one day? */
export const isMultiDay = (l: { date?: string | null; endsAt?: string | null }) => !!(l.date && l.endsAt && !sameDay(l.date, l.endsAt));

/**
 * Short "when" line for cards and lists:
 *   "Sat 12 Dec, 18:00", "Sat 12 Dec, 18:00 to 22:00",
 *   "Sun 21 Feb to Sun 28 Feb", or "On now, until Sun 28 Feb".
 */
export function fmtWhen(l: { date?: string | null; endsAt?: string | null }, now = Date.now()): string {
  if (!l.date) return "";
  const start = l.date, end = l.endsAt;
  if (end && isMultiDay(l)) {
    const on = +new Date(start) <= now && eventEndMs(l) >= now;
    return on ? `On now, until ${fmtDay(end)}` : `${fmtDay(start)} to ${fmtDay(end)}`;
  }
  if (end && hasStartTime(start) && hasStartTime(end)) return `${fmtDay(start)}, ${fmtTime(start)} to ${fmtTime(end)}`;
  return `${fmtDay(start)}, ${fmtStart(start)}`;
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Distance in km between two points (haversine). */
export function km(a: GeoPoint, b: GeoPoint): number {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const fmtKm = (d: number) => (d < 1 ? Math.round(d * 1000) + " m" : d.toFixed(d < 10 ? 1 : 0) + " km");

export const initials = (name: string) =>
  (name || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

export const firstName = (name: string) => (name || "").trim().split(/\s+/)[0] || "there";

/** 2507xxxxxxxx -> +250 78x xxx xxx */
export function fmtPhone(p: string | null | undefined): string {
  if (!p) return "";
  const d = p.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("250")) return `+250 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
  return p;
}

/** Accepts 078..., 78..., 25078..., +250 78... and returns 2507xxxxxxxx or null. */
export function normalisePhone(input: string): string | null {
  const d = input.replace(/\D/g, "").replace(/^0(?=7)/, "");
  if (/^7\d{8}$/.test(d)) return "250" + d;
  if (/^2507\d{8}$/.test(d)) return d;
  return null;
}
