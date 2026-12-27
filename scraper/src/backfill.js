// Photo backfill (Tobi, 27 Dec 2026): events already stored as needs_photo get the photo finder again,
// at most `limit` (20) a run and at most once per listing every `retryHours` (24). When the try was, and
// what it found, is kept in check_result.photoSearch {at, found, reason | image, page}: no migration needed.
//
// Found: image and photo_credit are set, the AI moderator checks the listing with its new image, and the
// status becomes live only when no other reason is open (the copied-description, month-only date and app
// check reasons stay) and auto-live is on; otherwise pending_review. Not found: only check_result changes.
// Runs with --push (and in the worker) after the sync, with the service role key, like the sync.
//
// Web search (src/photosearch.js, optional): rows the finder still has no photo for are searched for on the
// web when BRAVE_SEARCH_API_KEY is set, each at most once every 7 days (check_result.photoSearch.webAt),
// never-searched first, within the search budget.
import { imageKey } from "./photos.js";
import { dueForSearch, SEARCH_RETRY_DAYS } from "./photosearch.js";
import { moderationReasons, NO_IMAGE_WHY, IMAGES_OFF_WHY } from "./decide.js";
import { isPastEvent } from "./validate.js";

export const BACKFILL_LIMIT = 20;
export const BACKFILL_RETRY_HOURS = 24;
const ROW_COLS = "id,type,category,title,description,starts_at,ends_at,address,lat,lng,price,source_name,source_url,check_result,updated_at";

const lastTry = (row) => {
  const t = Date.parse(row.check_result?.photoSearch?.at ?? "");
  return Number.isNaN(t) ? null : t;
};
const flagsOf = (row) => [].concat(row.check_result?.flags ?? row.check_result?.fixes ?? []).map(String);
const MONTH_ONLY = /the source gives only the month/i;

/** A stored row as a listing, for the finder, the past check and the moderator. */
export function rowToListing(row) {
  const kigali = row.starts_at ? new Date(new Date(row.starts_at).getTime() + 2 * 3600e3).toISOString() : "";
  return {
    rowId: row.id, type: row.type, category: row.category, title: row.title, description: row.description ?? "",
    date: row.starts_at, endsAt: row.ends_at ?? null, dateOnly: kigali.slice(11, 19) === "00:00:00",
    ...(flagsOf(row).some((f) => MONTH_ONLY.test(f)) ? { dateMonthOnly: kigali.slice(0, 7) } : {}),
    location: row.address ? { name: row.address, lat: row.lat ?? null, lng: row.lng ?? null } : null,
    price: row.price ?? null, sourceName: row.source_name, sourceUrl: row.source_url,
    image: null, reviewNotes: [], confidence: {},
  };
}

/**
 * Which needs_photo rows to try now: upcoming events not tried in the last retryHours,
 * never-tried first, then the one tried longest ago, then the one waiting longest.
 */
export function pickForBackfill(rows, { now = new Date(), limit = BACKFILL_LIMIT, retryHours = BACKFILL_RETRY_HOURS } = {}) {
  let skippedRecent = 0;
  let upcoming = 0;
  const ok = [];
  for (const row of rows) {
    if (row.type !== "event" || isPastEvent(rowToListing(row), now)) continue;
    upcoming++;
    const t = lastTry(row);
    if (t != null && now.getTime() - t < retryHours * 3600e3) { skippedRecent++; continue; }
    ok.push(row);
  }
  ok.sort((a, b) => (lastTry(a) ?? -Infinity) - (lastTry(b) ?? -Infinity) || Date.parse(a.updated_at || 0) - Date.parse(b.updated_at || 0));
  return { picked: ok.slice(0, limit), skippedRecent, upcoming };
}

async function allImages(base, headers, fetchImpl) {
  const taken = new Map();
  for (let offset = 0; ; offset += 1000) {
    const res = await fetchImpl(`${base}?select=id,title,image&image=not.is.null&order=id&limit=1000&offset=${offset}`, { headers });
    if (!res.ok) throw new Error(`Could not read listing images (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
    const page = await res.json();
    for (const r of page) if (r.image) taken.set(imageKey(r.image), r.title);
    if (page.length < 1000) return taken;
  }
}

const lastSearch = (row) => {
  const t = Date.parse(row.check_result?.photoSearch?.webAt ?? "");
  return Number.isNaN(t) ? -Infinity : t;
};

/**
 * @param {{url:string, key:string, fetchImpl?:Function, finder:{findAll:Function}, now?:Date, limit?:number,
 *   retryHours?:number, autoLive?:boolean, moderate?:Function|null, webSearch?:{findAll:Function}|null, searchRetryDays?:number}} opts
 */
export async function backfillPhotos({ url, key, fetchImpl = fetch, finder, now = new Date(), limit = BACKFILL_LIMIT, retryHours = BACKFILL_RETRY_HOURS, autoLive = true, moderate = null, webSearch = null, searchRetryDays = SEARCH_RETRY_DAYS }) {
  const base = url.replace(/\/+$/, "") + "/rest/v1/listings";
  const headers = { apikey: key, "Content-Type": "application/json", ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) };
  const r = { waiting: 0, skippedRecent: 0, tried: 0, found: 0, notFound: 0, live: 0, review: 0, log: [], errors: [], moderation: { calls: 0, cached: 0, failed: 0, usage: {} }, webSearch: null };

  const res = await fetchImpl(`${base}?select=${ROW_COLS}&status=eq.needs_photo&source=eq.scraped&type=eq.event&order=updated_at.asc&limit=1000`, { headers });
  if (!res.ok) throw new Error(`Could not read listings that need a photo (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
  const rows = await res.json();
  const { picked, skippedRecent, upcoming } = pickForBackfill(rows, { now, limit, retryHours });
  r.waiting = upcoming;
  r.skippedRecent = skippedRecent;
  if (!picked.length) return r;

  const taken = await allImages(base, headers, fetchImpl);
  const listings = picked.map(rowToListing);
  const found = await finder.findAll(listings, { taken });
  r.tried = picked.length;
  const at = now.toISOString();

  // Still no photo: search the web for the ones not searched in the last searchRetryDays.
  const searchedNow = new Set();
  if (webSearch) {
    const rowOf = new Map(listings.map((l, i) => [l, picked[i]]));
    const due = found.results.filter((x) => !x.found && dueForSearch(rowOf.get(x.listing), now, searchRetryDays))
      .map((x) => x.listing).sort((a, b) => lastSearch(rowOf.get(a)) - lastSearch(rowOf.get(b)));
    const web = await webSearch.findAll(due, { taken });
    r.webSearch = { queries: web.queries, searched: 0, found: web.found, stopped: web.stopped };
    for (const w of web.results) {
      if (w.searched) { searchedNow.add(w.listing); r.webSearch.searched++; }
      const i = found.results.findIndex((y) => y.listing === w.listing);
      if (w.found) found.results[i] = w;
      else if (w.searched) found.results[i] = { ...found.results[i], reason: `${found.results[i].reason}; ${w.reason}` };
    }
    if (web.stopped) r.log.push(`web search stopped: ${web.stopped}`);
  }

  for (const [i, row] of picked.entries()) {
    const l = listings[i];
    const x = found.results.find((y) => y.listing === l) ?? { found: false, reason: "not looked at" };
    const webAt = searchedNow.has(l) ? at : row.check_result?.photoSearch?.webAt;
    const web = { ...(webAt ? { webAt } : {}), ...(x.found && x.via ? { via: x.via } : {}) };
    let patch;
    if (x.found && l.image && l.image.length <= 2048) {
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
      }
      // Keep what is still open; the photo reasons and the old moderator verdict (made without the image) go.
      const kept = flagsOf(row).filter((f) => f !== NO_IMAGE_WHY && f !== IMAGES_OFF_WHY && !/^AI moderator:/.test(f) && f !== "Not checked by the AI moderator.");
      let reasons = [...kept, ...moderationReasons(moderation)];
      let status = reasons.length ? "pending_review" : "live";
      if (status === "live" && !autoLive) { status = "pending_review"; reasons = ["Auto-live is off in the scraper settings."]; }
      patch = {
        image: l.image, photo_credit: l.photoCredit, status,
        check_result: { pass: status === "live", fixes: reasons, flags: reasons, photoSearch: { at, found: true, image: l.image, page: l.photoPage, ...web } },
      };
    } else {
      patch = { check_result: { ...(row.check_result || {}), photoSearch: { at, found: false, reason: String(x.reason || "").slice(0, 500), ...web } } };
    }
    const up = await fetchImpl(`${base}?id=eq.${encodeURIComponent(row.id)}`, { method: "PATCH", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify(patch) });
    if (!up.ok) { r.errors.push(`${row.title}: photo update failed (${up.status}) ${(await up.text()).slice(0, 200)}`); continue; }
    if (patch.image) {
      r.found++;
      if (patch.status === "live") r.live++; else r.review++;
      r.log.push(`backfill photo found: ${row.title} -> ${patch.image} from ${l.photoPage}${x.via ? ` via ${x.via}` : ""} (now ${patch.status})`);
    } else {
      r.notFound++;
      r.log.push(`backfill no photo: ${row.title} (${patch.check_result.photoSearch.reason})`);
    }
  }
  return r;
}
