import { eventEndMs } from "./check.js";
// Drop past events and duplicates.

export function isPastEvent(l, now = new Date()) {
  if (l.type !== "event" || !l.date) return false;
  // Only the month is known (say "2027-04" from a calendar that shows 1 April): past once that month is over in Kigali.
  if (l.dateMonthOnly) {
    const [y, m] = String(l.dateMonthOnly).split("-").map(Number);
    return Date.UTC(y, m, 1) - 2 * 3600e3 <= now.getTime();
  }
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

// Words that say nothing about which event it is (or are in every title around here).
const STOP = new Set(("the and for with from into this that annual edition international conference congress summit forum " +
  "meeting assembly general africa african rwanda kigali east west global world association society event events expo " +
  "exhibition festival tbc tba").split(" "));
const words = (t) => new Set(normText(t).split(" ").filter((w) => w.length >= 3 && !/^\d+(st|nd|rd|th)?$/.test(w) && !STOP.has(w)));
/** Acronyms in a title: AHAIC, EAPCE (from "EAPCE'27"), AfSBT. None from a title written all in capitals. */
function acronyms(t) {
  const s = String(t);
  if (s === s.toUpperCase()) return new Set();
  return new Set((s.match(/\b[A-Za-z]{3,8}\b/g) || [])
    .filter((w) => (w.match(/[A-Z]/g) || []).length >= 2)
    .map((w) => w.toLowerCase()).filter((w) => !STOP.has(w)));
}

/** Titles that name the same event: a shared acronym, or most of their telling words in common. */
export function similarTitles(a, b) {
  const [aa, ab] = [acronyms(a), acronyms(b)];
  if ([...aa].some((x) => ab.has(x))) return true;
  const [wa, wb] = [words(a), words(b)];
  if (!wa.size || !wb.size) return false;
  const shared = [...wa].filter((w) => wb.has(w)).length;
  return shared / new Set([...wa, ...wb]).size >= 0.6;
}

const kigaliMonth = (v) => kigaliDay(v).slice(0, 7);

/**
 * The same event listed by two sources under different titles and venue spellings (say the RCB calendar
 * and the organiser's own site): similar titles, and the same Kigali start day, or the new start inside the
 * other's run, or the same month when either side only knows the month. b is a listings row or a listing.
 */
export function sameEvent(a, b) {
  if (!similarTitles(a.title, b.title)) return false;
  const aStart = a.date ?? a.starts_at, bStart = b.date ?? b.starts_at;
  const bEnd = b.endsAt ?? b.ends_at;
  if (!aStart || !bStart) return false;
  if (a.dateMonthOnly || b.dateMonthOnly) return kigaliMonth(aStart) === kigaliMonth(bStart);
  const day = kigaliDay(aStart);
  if (day === kigaliDay(bStart)) return true;
  return Boolean(bEnd) && day >= kigaliDay(bStart) && day <= kigaliDay(bEnd);
}
