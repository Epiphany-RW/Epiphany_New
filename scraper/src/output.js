// Writing results: the JSON file for the admin "Scraper import", and the
// Supabase sync for --push (insert new rows live or pending_review, update known ones).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decideStatus } from "./decide.js";
import { normText } from "./validate.js";
import { imageKey } from "./photos.js";

const int = (n) => (n == null || Number.isNaN(n) ? null : Math.round(n));
const cut = (s, max) => (s == null || s === "" ? null : String(s).trim().slice(0, max) || null);

/** An official booking / tickets link, as 0008_booking_links.sql allows it: https, a host with a dot, at most 500 characters. */
export function bookingUrlOf(u) {
  const v = typeof u === "string" ? u.trim() : "";
  if (!v || v.length > 500 || !/^https:\/\/[^\s/?#]+\.\S*$/i.test(v)) return null;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

/** 0015_security_hardening.sql: the links stored on a listing must be https. */
export const isHttps = (u) => typeof u === "string" && /^https:\/\//i.test(u);
const httpsOrNull = (u) => (isHttps(u) ? u : null);

/** A photo credit with any link that isn't https left out (the database refuses those). */
function creditOf(c) {
  if (!c) return null;
  return { ...c, ...("sourceUrl" in c ? { sourceUrl: httpsOrNull(c.sourceUrl) } : {}), ...("licenseUrl" in c ? { licenseUrl: httpsOrNull(c.licenseUrl) } : {}) };
}

/**
 * Listing -> row for public.listings, matching supabase/migrations/0001_init.sql and
 * 0004_review_queue.sql (image_candidate). id, created_at and updated_at come from the database.
 */
export function toRow(l, status = "pending_review", reasons = l.lastFixes ?? []) {
  return {
    type: l.type,
    category: cut(l.category, 60) ?? "",
    title: cut(l.title, 120) ?? "",
    description: String(l.description ?? "").slice(0, 5000),
    image: l.image && !/^data:/i.test(l.image) ? l.image.slice(0, 2048) : null,
    image_small: null,
    image_candidate: l.imageCandidate && isHttps(l.imageCandidate.url) ? l.imageCandidate : null,
    photo_credit: l.image ? creditOf(l.photoCredit) : null,
    lat: l.location?.lat ?? null,
    lng: l.location?.lng ?? null,
    address: cut(l.location?.name, 200),
    starts_at: l.date || null,
    ends_at: l.type === "event" ? l.endsAt || null : null,
    price: int(l.price),
    capacity: int(l.capacity),
    hours: cut(l.hours, 200),
    price_range: cut(l.priceRange, 60),
    stock: int(l.stock),
    delivery: !!l.delivery,
    pickup: !!l.pickup,
    source: "scraped",
    source_name: cut(l.sourceName, 120),
    source_url: cut(l.sourceUrl, 2048),
    status,
    // The admin Review page shows check_result.flags (web/src/lib/store-remote.ts) and works the
    // fixes out itself; fixes are what an operator sees on a listing that is not live.
    check_result: { pass: status === "live", fixes: reasons, flags: reasons },
    // 0008: only written when the listing has a valid official booking link, so
    // pushes keep working against a database where 0008 hasn't been run yet.
    ...(bookingUrlOf(l.bookingUrl) ? { booking_url: bookingUrlOf(l.bookingUrl), booking_note: cut(l.bookingNote, 200) } : {}),
  };
}

export function buildReport(listings, meta) {
  return {
    generator: "epiphany-scraper 0.3",
    generatedAt: new Date().toISOString(),
    ...meta,
    note: "Fields come from the page at sourceUrl. 'decision' is the outcome before the AI moderator and before comparing with rows already in Supabase: drop, needs_photo, pending_review, or live (if the moderator agrees).",
    listings: listings.map((l) => ({ ...l, source: "scraped", status: "pending_review" })),
  };
}

export function writeReport(report, outDir, day = new Date()) {
  mkdirSync(outDir, { recursive: true });
  const kigaliDay = new Date(day.getTime() + 2 * 3600e3).toISOString().slice(0, 10);
  const file = join(outDir, `listings-${kigaliDay}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  return file;
}

const COLS = "id,type,title,starts_at,ends_at,address,price,source,source_name,source_url,status,image";
const THIS_RUN = "(this run)";
/** A place's name for matching: case, accents, punctuation and the word "the" ignored. */
export const placeKey = (s) => normText(s).replace(/\bthe\b/g, " ").replace(/\s+/g, " ").trim();

async function fetchAllRows(base, headers, fetchImpl) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await fetchImpl(`${base}?select=${COLS}&order=id&limit=1000&offset=${offset}`, { headers });
    if (!res.ok) throw new Error(`Could not read listings (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/**
 * --push. Service role key (bypasses row-level security; the listings_guard trigger trusts it).
 * - Known page (same source_url, a row with source 'scraped'): update a changed date or price;
 *   a cancellation sets status 'removed'. Never re-inserts, never touches rows taken down.
 * - Known place (any row of type place with the same placeKey title, say the admin's p-kgm):
 *   the same listing. A scraped row is updated as above; any other row is left as it is (unchanged).
 * - New: decideStatus() with the AI moderator's verdict: dropped (logged in r.dropped, not stored),
 *   needs_photo, pending_review (reasons in check_result) or live. autoLive=false: never live.
 * Rows whose source is not 'scraped' (admin or operator) are never changed.
 */
export async function syncToSupabase(listings, { url, key, fetchImpl = fetch, now = new Date(), autoLive = true, moderate = null }) {
  const base = url.replace(/\/+$/, "") + "/rest/v1/listings";
  // Legacy service_role keys are JWTs and go in both headers; new sb_secret_ keys go in apikey only.
  const headers = { apikey: key, "Content-Type": "application/json", ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) };
  const r = { insertedLive: 0, insertedReview: 0, insertedNeedsPhoto: 0, insertedWithFoundPhoto: 0, flagged: 0, updated: 0, unchanged: 0, skippedRemoved: 0, dropped: [], decisions: [], errors: [],
    moderation: { calls: 0, cached: 0, failed: 0, usage: {} } };
  const existing = await fetchAllRows(base, headers, fetchImpl);
  const perUrl = new Map();
  for (const l of listings) perUrl.set(l.sourceUrl, (perUrl.get(l.sourceUrl) || 0) + 1);
  // Calendars that list other people's events (aggregated: the RCB feed) go last, so the organiser's
  // own listing of the same event is stored first and the calendar's copy is dropped as a duplicate.
  const ordered = [...listings.filter((l) => !l.aggregated), ...listings.filter((l) => l.aggregated)];

  for (let l of ordered) {
    // A calendar entry may link to the organiser's page; it only ever matches rows it stored itself.
    const fromPage = existing.filter((row) => row.id !== THIS_RUN && row.source === "scraped" && row.source_url === l.sourceUrl
      && (!l.aggregated || row.source_name === l.sourceName));
    const match = fromPage.find((row) => normText(row.title) === normText(l.title))
      ?? (fromPage.length === 1 && perUrl.get(l.sourceUrl) === 1 ? fromPage[0] : null)
      ?? (l.type === "place" && placeKey(l.title) ? existing.find((row) => row.id !== THIS_RUN && row.type === "place" && placeKey(row.title) === placeKey(l.title)) ?? null : null);

    if (match) {
      if (match.status === "removed") { r.skippedRemoved++; continue; }
      if (match.source !== "scraped") {
        r.unchanged++;
        r.decisions.push(`unchanged: ${l.title} (already listed as ${match.id}, added by ${match.source || "someone"}; the scraper never edits it)`);
        continue;
      }
      const patch = {};
      if (l.type === "event" && (l.eventStatus === "cancelled" || l.eventStatus === "postponed")) {
        patch.status = "removed";
        patch.check_result = { pass: false, fixes: [`The source says this event is ${l.eventStatus} (checked ${now.toISOString().slice(0, 10)}).`] };
      } else {
        // A month-only date (the 1st as a placeholder) never replaces a date already stored.
        if (l.date && !l.dateMonthOnly && new Date(l.date).getTime() !== new Date(match.starts_at).getTime()) patch.starts_at = l.date;
        if (l.type === "event" && !l.dateMonthOnly && l.endsAt && (!match.ends_at || new Date(l.endsAt).getTime() !== new Date(match.ends_at).getTime())) patch.ends_at = l.endsAt;
        if (l.price != null && l.price !== match.price) patch.price = int(l.price);
      }
      if (!Object.keys(patch).length) { r.unchanged++; continue; }
      const res = await fetchImpl(`${base}?id=eq.${encodeURIComponent(match.id)}`, { method: "PATCH", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify(patch) });
      if (res.ok) r.updated++;
      else r.errors.push(`${l.title}: update failed (${res.status}) ${(await res.text()).slice(0, 200)}`);
      continue;
    }

    if (l.type === "place" && existing.some((row) => row.id === THIS_RUN && row.type === "place" && placeKey(row.title) === placeKey(l.title))) {
      r.dropped.push({ title: l.title, source_url: l.sourceUrl, reason: "Duplicate of a place found earlier in this run (same title)." });
      continue;
    }
    if (!isHttps(l.sourceUrl)) {
      r.dropped.push({ title: l.title, source_url: l.sourceUrl, reason: "The source page isn't https, and Epiphany only links to https pages." });
      continue;
    }
    // A photo the finder found must not be a picture another listing already shows (say the site's general image).
    if (l.imageFrom === "photo-finder" && l.image) {
      const twin = existing.find((row) => row.image && imageKey(row.image) === imageKey(l.image) && normText(row.title) !== normText(l.title));
      if (twin) {
        r.decisions.push(`photo not used: ${l.title} (${l.image} is already used by "${twin.title}")`);
        l = { ...l, image: null, photoCredit: null, imageFrom: null };
      }
    }
    const pre = decideStatus(l, { now, existing, preview: true });
    if (pre.status === "drop") { r.dropped.push({ title: l.title, source_url: l.sourceUrl, reason: pre.reasons[0] }); continue; }
    let moderation = null;
    if (moderate) {
      try {
        moderation = await moderate(l);
        if (moderation.cached) r.moderation.cached++; else r.moderation.calls++;
        for (const k of ["input_tokens", "output_tokens"]) r.moderation.usage[k] = (r.moderation.usage[k] || 0) + (moderation.usage?.[k] || 0);
      } catch (e) {
        if (e.fatal) throw e;
        r.moderation.failed++;
        moderation = { verdict: "flag", reasons: [`The AI check failed (${e.message}), so a person should look.`], confidence: "low" };
      }
      if (moderation.verdict === "flag") r.flagged++;
    }
    const d = decideStatus(l, { now, existing, moderation, autoLive });
    const res = await fetchImpl(base, { method: "POST", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify(toRow(l, d.status, d.reasons)) });
    if (res.ok) {
      if (d.status === "live") r.insertedLive++; else if (d.status === "needs_photo") r.insertedNeedsPhoto++; else r.insertedReview++;
      if (l.imageFrom === "photo-finder" && l.image) r.insertedWithFoundPhoto++;
      r.decisions.push(`${d.status}: ${l.title}${d.reasons.length ? ` (${d.reasons.join(" ")})` : ""}`);
      existing.push({ id: THIS_RUN, type: l.type, title: l.title, starts_at: l.date, ends_at: l.endsAt ?? null, address: l.location?.name, source: "scraped", source_name: l.sourceName ?? null, source_url: l.sourceUrl, status: d.status, dateMonthOnly: l.dateMonthOnly, image: l.image ?? null });
    } else r.errors.push(`${l.title}: insert failed (${res.status}) ${(await res.text()).slice(0, 200)}`);
  }
  return r;
}
