// What happens to a new scraped listing (Tobi, 10 Dec 2026). The review queue
// holds only listings the AI moderator flags or that fail a fixable app rule.
//
//   drop            past, cancelled or postponed, duplicate, or not sure of the
//                   title, date (events), place (events, places) or price (items). Not stored; logged with the reason.
//   needs_photo     the page has no image we can use. Admins add one in their own list.
//   pending_review  the moderator flags it, or the app's rules check fails.
//   live            the rules check passes and the moderator says ok
//                   (pending_review instead when auto_live is off in the settings).
import { isPastEvent, dedupeKey } from "./validate.js";

const PHOTO_FIX = "Add a real photo of the event, place or item.";

/**
 * Why a listing is dropped, or null to keep it.
 * @param {object} l listing from the pipeline
 * @param {{now?: Date, existing?: {id:string,title:string,starts_at?:string,address?:string,source_url?:string}[]}} ctx
 */
export function dropReason(l, { now = new Date(), existing = [] } = {}) {
  const c = l.confidence || {};
  if (isPastEvent(l, now)) return "The event is in the past.";
  if (l.type === "event" && (l.eventStatus === "cancelled" || l.eventStatus === "postponed")) return `The source says the event is ${l.eventStatus}.`;
  if (c.title !== "high") return `Not sure of the title (confidence ${c.title || "unknown"}).`;
  if (l.type === "event" && c.date !== "high") return `Not sure of the date (confidence ${c.date || "unknown"}).`;
  // Items: shops often deliver nationwide, so the place is optional; the price must be sure instead.
  if (l.type === "item" && c.price !== "high") return `Not sure of the price (confidence ${c.price || "unknown"}).`;
  if (l.type !== "item" && c.location !== "high") return `Not sure of the place (confidence ${c.location || "unknown"}).`;
  const key = dedupeKey(l);
  // (A row from the same page with the same title is matched and updated by the sync, never re-inserted.)
  for (const row of existing) {
    if (dedupeKey({ title: row.title, date: row.starts_at, location: { name: row.address || "" } }) === key) {
      return `Duplicate of listing ${row.id} (same title, day and place).`;
    }
  }
  return null;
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

  const reasons = [];
  if (!preview) reasons.push(...moderationReasons(moderation));
  for (const f of l.lastFixes || []) if (f !== PHOTO_FIX) reasons.push(`App check: ${f}`);
  if (!l.descriptionOwnWords) reasons.push("The description is copied from the source, not written in our own words.");

  if (!l.image) {
    const why = l.imageAllowed === false ? "Images from this source are switched off." : "The source page has no image for this listing.";
    return { status: "needs_photo", reasons: [why, ...reasons] };
  }
  if (reasons.length) return { status: "pending_review", reasons };
  if (!autoLive) return { status: "pending_review", reasons: ["Auto-live is off in the scraper settings."] };
  return { status: "live", reasons: [] };
}
