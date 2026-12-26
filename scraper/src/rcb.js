// Rwanda Convention Bureau events calendar: the JSON behind https://rcb.rw/events
// (GET https://rcb.rw/api/cms/events, {items: [{id, title, description, date, location, website, month, year}]}).
// Not published as an official feed; approved as a source by Tobi on 26 Dec 2026, credited and linked.
// No images in the feed, so every listing goes to the needs_photo flow. Descriptions are RCB's text
// (not sent to the AI), so they are marked as copied for review.
import { decodeEntities } from "./html.js";
import { toIso, toEndIso } from "./dates.js";
import { guessCategory } from "./categorize.js";
import { isPastEvent, normText } from "./validate.js";

export const RCB_CALENDAR = "https://rcb.rw/events";
export const RCB_NAME = "Rwanda Convention Bureau";
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const EXCERPT_NOTE = "Description is RCB's own text. Rewrite it in our own words before publishing.";

/** Venue abbreviations the calendar uses, spelled out so the map lookup finds them. */
const VENUES = { kcc: "Kigali Convention Centre", kcev: "Kigali Conference and Exhibition Village" };

const clean = (s) => decodeEntities(String(s ?? "")).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, " ");
const oneLine = (s) => clean(s).replace(/\s+/g, " ").trim();
/** Paragraphs kept, spaces tidied, at most one blank line in a row. */
const paragraphs = (s) => clean(s).split("\n").map((l) => l.replace(/[ \t\r\f\v]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();

/**
 * The calendar stores an event known only by its month as the 1st of that month (BAL "2027-05-01",
 * the malaria conference "in April 2027" as "2027-04-01"). A 1st counts as real only when the text says so.
 */
export function isMonthPlaceholder(e) {
  const m = String(e?.date ?? "").match(/^(\d{4})-(\d{2})-01$/);
  if (!m) return false;
  const text = String(e.description ?? "").toLowerCase();
  if (text.includes(`${m[1]}-${m[2]}-01`)) return false;
  const month = MONTHS[Number(m[2]) - 1];
  if (new RegExp(`\\b0?1(st)?\\s+(of\\s+)?${month}\\b|\\b${month}\\s+0?1(st)?\\b`).test(text)) return false;
  return true;
}

// Words in a title that don't say which event it is, for matching it to its website.
const GENERIC = new Set(("the and for with from international conference congress summit forum meeting assembly general africa african " +
  "rwanda kigali east west global world association society annual edition event events expo exhibition").split(" "));

/** Clues to recognise the event's own website: acronyms, initials of the capitalised words, telling words. */
function titleClues(title) {
  const t = String(title);
  const acr = (t.match(/\b[A-Za-z]{3,8}\b/g) || []).filter((w) => (w.match(/[A-Z]/g) || []).length >= 2 && w !== w.toUpperCase() || /^[A-Z]{3,8}$/.test(w))
    .map((w) => w.toLowerCase()).filter((w) => !GENERIC.has(w));
  const initials = (t.replace(/\([^)]*\)/g, " ").match(/\b[A-Z][a-z]+/g) || []).filter((w) => w !== "The").map((w) => w[0]).join("").toLowerCase();
  const words = normText(t).split(" ").filter((w) => w.length >= 4 && !/\d/.test(w) && !GENERIC.has(w));
  return { acr, initials: initials.length >= 3 ? initials : null, words };
}

/**
 * The event's own page when RCB gives one that is https and plainly about this event (its host or path
 * carries the event's acronym, initials or a telling word of its title); otherwise RCB's calendar.
 * Wrapped links (security gateways, ?url= redirects), example.com and social sites are never used.
 */
export function eventPageUrl(website, title) {
  const w = typeof website === "string" ? website.trim() : "";
  if (!/^https:\/\//i.test(w) || w.length > 2048) return RCB_CALENDAR;
  let u;
  try { u = new URL(w); } catch { return RCB_CALENDAR; }
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (u.protocol !== "https:" || !host.includes(".")) return RCB_CALENDAR;
  if (/(^|\.)(example\.(com|org|net)|rcb\.rw|facebook\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|youtube\.com|bit\.ly|tinyurl\.com)$/.test(host)) return RCB_CALENDAR;
  if (/fmlurlsvc|[?&](url|u|redirect|target)=/i.test(w)) return RCB_CALENDAR;
  const parts = [...host.split(".").slice(0, -1).join(".").split(/[^a-z0-9]+/), ...decodeURIComponent(u.pathname).toLowerCase().split(/[^a-z0-9]+/)].filter(Boolean);
  const { acr, initials, words } = titleClues(title);
  const hit = parts.some((p) =>
    acr.some((a) => p === a || (a.length >= 4 && p.includes(a))) ||
    (initials && (p === initials || (initials.length >= 4 && p.includes(initials)))) ||
    words.some((x) => p === x || p.includes(x)));
  return hit ? w : RCB_CALENDAR;
}

function locationOf(raw) {
  const s = oneLine(raw);
  if (!s || /^(undefined|null|tba|tbc|n\/a)$/i.test(s)) return { location: null, level: null, note: null };
  const tbc = /\b(tbc|tba|to be (confirmed|announced))\b/i.test(s);
  const base = s.replace(/\b(tbc|tba)\b/gi, "").replace(/\s+/g, " ").trim();
  const name = VENUES[base.toLowerCase()] ?? base;
  const cityOnly = /^kigali(,\s*rwanda)?$/i.test(name);
  const note = tbc ? "RCB says the venue is still to be confirmed." : cityOnly ? "RCB names only the city, not the venue." : null;
  return { location: { name, lat: null, lng: null }, level: tbc || cityOnly ? "medium" : "high", note };
}

/** One calendar entry -> listing (or null when it has no title or no readable date). */
export function fromRcbEvent(e) {
  const title = oneLine(e?.title);
  const start = toIso(String(e?.date ?? "").trim());
  if (!title || !start) return null;
  const description = paragraphs(e.description);
  const notes = [];
  const confidence = { title: "high" };
  const l = { type: "event", title, description, descriptionOwnWords: false, sourceName: RCB_NAME, aggregated: true, rcbId: e.id != null ? String(e.id) : null, reviewNotes: notes, confidence };
  if (description) { notes.push(EXCERPT_NOTE); confidence.description = "medium"; }

  const cat = guessCategory("event", [], `${title} ${description}`, title);
  l.category = cat.category;
  confidence.category = cat.confidence;

  l.date = start.iso;
  l.dateOnly = true;
  l.eventStatus = "unknown";
  if (isMonthPlaceholder(e)) {
    l.dateMonthOnly = String(e.date).slice(0, 7);
    l.endsAt = null;
    confidence.date = "low";
    notes.push("RCB gives only the month; the 1st is a placeholder. Set the real date before publishing.");
  } else {
    // "Dates: 2027-02-28 to 2027-03-03" in RCB's text, when it starts on the calendar's day.
    const range = description.match(/Dates:\s*(\d{4}-\d{2}-\d{2})\s*(?:to|-|–)\s*(\d{4}-\d{2}-\d{2})/i);
    l.endsAt = range && range[1] === String(e.date).trim() ? toEndIso(range[2], l.date) : null;
    confidence.date = "high";
    notes.push("Source gives the date but no start time. Add the time if you can confirm it.");
  }

  const loc = locationOf(e.location);
  l.location = loc.location;
  if (loc.level) confidence.location = loc.level;
  if (loc.note) notes.push(loc.note);

  l.sourceUrl = eventPageUrl(e.website, title);
  if (l.sourceUrl === RCB_CALENDAR && typeof e.website === "string" && /^https?:\/\//i.test(e.website.trim())) {
    notes.push(`RCB's link for it (${e.website.trim().slice(0, 200)}) is not https or not plainly the event's page, so the listing links to RCB's calendar.`);
  }
  l.image = null;
  l.price = null;
  return l;
}

/**
 * The whole feed -> upcoming listings. Past entries (most of the calendar) are counted, not listed.
 * @returns {{listings: object[], skippedPast: number, skippedInvalid: number}}
 */
export function readRcbFeed(json, { now = new Date() } = {}) {
  const items = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : null;
  if (!items) throw new Error("The RCB feed has no items list.");
  const out = { listings: [], skippedPast: 0, skippedInvalid: 0 };
  for (const e of items) {
    const l = fromRcbEvent(e);
    if (!l) { out.skippedInvalid++; continue; }
    if (isPastEvent(l, now)) { out.skippedPast++; continue; }
    out.listings.push(l);
  }
  return out;
}
