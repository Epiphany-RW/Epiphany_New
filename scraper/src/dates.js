import { RW_OFFSET } from "./constants.js";

/**
 * Normalise a date or date-time string to ISO with an offset.
 * No offset on the source means Kigali time. Returns {iso, dateOnly} or null.
 */
export function toIso(value, endOfDay = false) {
  if (!value || typeof value !== "string") return null;
  const s = value.trim();
  let m = s.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (m) return { iso: `${m[1]}T${endOfDay ? "23:59" : "00:00"}:00${RW_OFFSET}`, dateOnly: true };
  m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  const sec = m[3] || ":00";
  let off = m[5] || RW_OFFSET;
  if (off !== "Z" && !off.includes(":")) off = off.slice(0, 3) + ":" + off.slice(3);
  const iso = `${m[1]}T${m[2]}${sec}${off === "Z" ? "Z" : off}`;
  return Number.isNaN(new Date(iso).getTime()) ? null : { iso, dateOnly: false };
}

/**
 * The end of an event as the app stores it (listings.ends_at). A date with no
 * time is kept as 00:00 Kigali, which the app reads as "all of that day".
 * A date-only end on the start's own day adds nothing, so it is dropped
 * (the database also requires ends_at > starts_at).
 */
export function toEndIso(value, startIso) {
  const end = toIso(value);
  if (!end) return null;
  if (end.dateOnly && startIso && end.iso.slice(0, 10) === new Date(+new Date(startIso) + 2 * 3600e3).toISOString().slice(0, 10)) return null;
  return end.iso;
}
