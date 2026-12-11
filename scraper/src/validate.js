import { eventEndMs } from "./check.js";
// Drop past events and duplicates.

export function isPastEvent(l, now = new Date()) {
  if (l.type !== "event" || !l.date) return false;
  // With an end: past once it is over (same rule as the app's eventEndMs).
  if (l.endsAt) { const t = eventEndMs(l); return !Number.isNaN(t) && t < now.getTime(); }
  const end = new Date(l.date);
  if (Number.isNaN(end.getTime())) return false;
  if (l.dateOnly) end.setTime(end.getTime() + 24 * 3600e3 - 1); // a start with no time: the whole day counts
  return end.getTime() < now.getTime();
}

export const normText = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** The calendar day in Kigali (UTC+2), whatever offset the timestamp was written with. */
export function kigaliDay(value) {
  if (!value) return "";
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return String(value).slice(0, 10);
  return new Date(t + 2 * 3600e3).toISOString().slice(0, 10);
}

/** Normalised title | Kigali day | venue (the address up to the first comma). */
export function dedupeKey(l) {
  const place = String(l.location?.name ?? l.address ?? "").split(",")[0];
  return [normText(l.title), kigaliDay(l.date ?? l.starts_at), normText(place)].join("|");
}

const filled = (l) => Object.values(l).filter((v) => v != null && v !== "" && !(Array.isArray(v) && !v.length)).length;

export function dedupe(list) {
  const map = new Map();
  for (const l of list) {
    const k = dedupeKey(l);
    const prev = map.get(k);
    if (!prev || filled(l) > filled(prev)) map.set(k, l);
  }
  return [...map.values()];
}
