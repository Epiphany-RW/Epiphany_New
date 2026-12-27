// What happens to a new scraped listing (Tobi, 14 Dec 2026; was 10 Dec 2026).
// Unsure is not wrong: a listing the AI was unsure about now reaches the admin
// Review queue with a reason saying what to check, instead of vanishing.
//
//   drop            past (by the date or the AI's best guess of it), cancelled or postponed,
//                   a duplicate, no usable title (blank, a placeholder like "Unknown", or no
//                   title confidence at all), or an event with no readable date.
//                   Not stored; logged with the reason.
//   needs_photo     the page has no image we can use. Admins add one in their own list.
//                   Wins over review; the review reasons below are kept with it.
//   pending_review  the AI was not sure (medium or low) of the title, the date (events),
//                   the place (events, places) or the price (items): one "Check the ..." reason
//                   per field, with the AI's best guess. Or the moderator flags it, or the
//                   app's rules check fails.
//   live            the rules check passes, the AI was sure of everything and the moderator
//                   says ok (pending_review instead when auto_live is off in the settings).
// A place already listed (same page, or the same title ignoring case, punctuation and "the")
// is matched in output.js syncToSupabase and never reaches this decision.
import { isPastEvent, dedupeKey, kigaliDay, sameEvent } from "./validate.js";

const PHOTO_FIX = "Add a real photo of the event, place or item.";
/** Why a listing needs a photo, as stored in check_result (the photo backfill removes these once it finds one). */
export const NO_IMAGE_WHY = "The source page has no image for this listing.";
export const IMAGES_OFF_WHY = "Images from this source are switched off.";
const PLACEHOLDER_TITLE = /^(unknown|untitled|tba|tbc|n\/?a|none|null|event|place|item)$/i;
const LEVELS = ["high", "medium", "low"];

/**
 * Why a listing is dropped, or null to keep it.
 * @param {object} l listing from the pipeline
 * @param {{now?: Date, existing?: {id:string,title:string,starts_at?:string,address?:string,source_url?:string}[]}} ctx
 */
export function dropReason(l, { now = new Date(), existing = [] } = {}) {
  const c = l.confidence || {};
  const title = String(l.title ?? "").trim();
  if (!title || PLACEHOLDER_TITLE.test(title) || !LEVELS.includes(c.title)) return "No title found on the page.";
  if (l.type === "event" && (!l.date || Number.isNaN(new Date(l.date).getTime()))) return "No date found for the event, so we can't tell it is upcoming.";
  if (isPastEvent(l, now)) return "The event is in the past.";
  if (l.type === "event" && (l.eventStatus === "cancelled" || l.eventStatus === "postponed")) return `The source says the event is ${l.eventStatus}.`;
  const key = dedupeKey(l);
  // (A row from the same page with the same title is matched and updated by the sync, never re-inserted.)
  for (const row of existing) {
    if (dedupeKey({ title: row.title, date: row.starts_at, location: { name: row.address || "" } }) === key) {
      return `Duplicate of listing ${row.id} (same title, day and place).`;
    }
  }
  // The same event under another title or venue spelling (a calendar like RCB's next to the organiser's own site).
  if (l.type === "event") {
    for (const row of existing) {
      if (row.type && row.type !== "event") continue;
      if (sameEvent(l, row)) return `Duplicate of listing ${row.id} (same event: "${row.title}" on the same ${l.dateMonthOnly ? "month" : "day"}).`;
    }
  }
  return null;
}

function dateGuess(l) {
  const start = kigaliDay(l.date);
  const end = l.endsAt ? kigaliDay(l.endsAt) : "";
  return end && end !== start ? `${start} to ${end}` : start;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The source knows only the month; the stored day (the 1st) is a placeholder a person must replace. */
function monthOnlyReason(ym) {
  const [y, m] = String(ym).split("-").map(Number);
  const name = MONTHS[m - 1] ?? "that month";
  return `Check the date: the source gives only the month (${name} ${y}). 1 ${name} is a placeholder, not the real day; set the real date before it goes live.`;
}

/**
 * What the AI was not sure of, as review reasons ([] when it was sure of everything that matters).
 * Title for all; date for events; place for events and places; price for items
 * (shops often deliver nationwide, so an item's place is optional).
 */
export function uncertaintyReasons(l) {
  const c = l.confidence || {};
  const out = [];
  const check = (label, level, guess, extra = "") => {
    if (level === "high") return;
    out.push(`Check the ${label}: the AI wasn't sure (${level || "not stated"}).${guess ? ` Its best guess: ${guess}.` : ""}${extra}`);
  };
  check("title", c.title, l.title ? `"${String(l.title).trim()}"` : null);
  if (l.type === "event" && l.dateMonthOnly) out.push(monthOnlyReason(l.dateMonthOnly));
  else if (l.type === "event") check("date", c.date, l.date ? dateGuess(l) : null);
  if (l.type !== "item") check("place", c.location, l.location?.name ? `"${l.location.name}"` : null, l.type === "event" ? " The page may list several venues." : "");
  if (l.type === "item") check("price", c.price, l.price != null ? `RWF ${Number(l.price).toLocaleString("en-US")}` : null);
  return out;
}

/** The moderator's answer as review reasons ([] when it is a confident ok). */
export function moderationReasons(m) {
  if (m == null) return ["Not checked by the AI moderator."];
  if (m.verdict === "flag") return m.reasons?.length ? m.reasons.map((r) => `AI moderator: ${r}`) : ["AI moderator: flagged, no reason given."];
  if (m.confidence === "low") return ["AI moderator: said ok but was unsure."];
  return [];
}

/**
 * @param {object} l listing from the pipeline (with lastFixes from check.js)
 * @param {{now?: Date, existing?: object[], moderation?: {verdict:string,reasons:string[],confidence:string}|null,
 *   autoLive?: boolean, preview?: boolean}} ctx  preview: skip the moderator (report before any AI check)
 * @returns {{status: "drop"|"needs_photo"|"pending_review"|"live", reasons: string[]}}
 */
export function decideStatus(l, { now = new Date(), existing = [], moderation = null, autoLive = true, preview = false } = {}) {
  const drop = dropReason(l, { now, existing });
  if (drop) return { status: "drop", reasons: [drop] };

  const reasons = uncertaintyReasons(l);
  if (!preview) reasons.push(...moderationReasons(moderation));
  for (const f of l.lastFixes || []) if (f !== PHOTO_FIX) reasons.push(`App check: ${f}`);
  if (!l.descriptionOwnWords) reasons.push("The description is copied from the source, not written in our own words.");

  if (!l.image) {
    const why = l.imageAllowed === false ? IMAGES_OFF_WHY : NO_IMAGE_WHY;
    return { status: "needs_photo", reasons: [why, ...reasons] };
  }
  if (reasons.length) return { status: "pending_review", reasons };
  if (!autoLive) return { status: "pending_review", reasons: ["Auto-live is off in the scraper settings."] };
  return { status: "live", reasons: [] };
}
