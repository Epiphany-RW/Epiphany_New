import type { GeoPoint } from "./types";

export const fmtRwf = (n: number) => "RWF " + Math.round(n).toLocaleString("en-US");

export function fmtPrice(p: number | null | undefined): string {
  if (p === 0) return "Free";
  if (p == null) return "";
  return fmtRwf(p);
}

/*
 * Kigali time everywhere. Rwanda is UTC+2 all year (no daylight saving), so
 * dates and times show the same for a visitor abroad as for someone in Kigali.
 */
export const TZ = "Africa/Kigali";
const KIGALI_MS = 2 * 3600e3;

/** Year, month (0-11), day, hours, minutes and weekday (0 = Sunday) of a moment, in Kigali. */
export function kigaliParts(when: string | number | Date) {
  const d = new Date(+new Date(when) + KIGALI_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), dow: d.getUTCDay() };
}
const pad2 = (n: number) => String(n).padStart(2, "0");
/** "YYYY-MM-DD" of a moment in Kigali (for date inputs). */
export function kigaliDate(when: string | number | Date): string {
  const p = kigaliParts(when);
  return `${p.y}-${pad2(p.m + 1)}-${pad2(p.d)}`;
}
/** "HH:MM" of a moment in Kigali (for time inputs). */
export function kigaliTime(when: string | number | Date): string {
  const p = kigaliParts(when);
  return `${pad2(p.h)}:${pad2(p.min)}`;
}
/** Today's date in Kigali, "YYYY-MM-DD". */
export const todayKigali = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
/** A date ("YYYY-MM-DD") and optional time ("HH:MM") entered as Kigali time, as an ISO instant. */
export function kigaliIso(date: string, time = "00:00"): string | null {
  const d = new Date(`${date}T${time}:00+02:00`);
  return Number.isNaN(+d) ? null : d.toISOString();
}
/** Calendar days from a to b, both counted, in Kigali (Mon to Wed = 3). */
export function kigaliDayCount(a: string, b: string): number {
  return Math.round((Date.parse(kigaliDate(b)) - Date.parse(kigaliDate(a))) / 864e5) + 1;
}

export const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ });
export const fmtLongDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
/** "12 Dec, 18:05" in Kigali time, for admin lists. */
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ });
/** "12 Dec 2026" in Kigali time. */
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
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
 * means "all of that day"). Without one: 6 hours after the start, or the
 * end of that day when the start time isn't announced yet ("Time TBA").
 */
export function eventEndMs(l: { date?: string | null; endsAt?: string | null }): number {
  if (l.endsAt) return +new Date(l.endsAt) + (hasStartTime(l.endsAt) ? 0 : 864e5);
  if (!l.date) return 0;
  return +new Date(l.date) + (hasStartTime(l.date) ? 6 * 3600e3 : 864e5);
}
const sameDay = (a: string, b: string) => kigaliDate(a) === kigaliDate(b);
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
