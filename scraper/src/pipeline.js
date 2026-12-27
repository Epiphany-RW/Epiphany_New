// Sources -> pages -> listings -> checked listings for review.
import { extractJsonLd, htmlToText, extractLinks, extractMeta, extractImages, imageAlt, statedPhotoCredit } from "./html.js";
import { fromJsonLd, kindOf } from "./jsonld.js";
import { isPastEvent, dedupe, dedupeKey } from "./validate.js";
import { checkListing } from "./check.js";
import { decideStatus } from "./decide.js";
import { readRcbFeed } from "./rcb.js";

const EXCERPT_NOTE = "Description is a short excerpt from the source. Rewrite it in our own words before publishing.";
const empty = (v) => v == null || v === "";
const normTitle = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Merge JSON-LD listings with AI listings for the same page. JSON-LD facts win; AI fills gaps and writes the description. */
export function mergeListings(fromLd, fromAi) {
  const out = fromLd.map((l) => ({ ...l, reviewNotes: [...(l.reviewNotes || [])], confidence: { ...(l.confidence || {}) } }));
  for (const a of fromAi) {
    const m = out.find((l) => normTitle(l.title) === normTitle(a.title));
    if (!m) { out.push(a); continue; }
    for (const [k, v] of Object.entries(a)) {
      if (k === "reviewNotes" || k === "confidence") continue;
      if (empty(m[k]) && !empty(v)) {
        m[k] = v;
        if (a.confidence?.[k]) m.confidence[k] = a.confidence[k];
      }
    }
    if (a.description) {
      m.description = a.description;
      m.descriptionOwnWords = true;
      m.reviewNotes = m.reviewNotes.filter((n) => n !== EXCERPT_NOTE);
      m.confidence.description = a.confidence?.description ?? "medium";
    }
    if (a.eventStatus === "cancelled" || a.eventStatus === "postponed") m.eventStatus = a.eventStatus;
    if (a.category && m.confidence.category !== "high") { m.category = a.category; m.confidence.category = a.confidence?.category ?? "medium"; }
    m.reviewNotes.push(...(a.reviewNotes || []).filter((n) => !m.reviewNotes.includes(n)));
  }
  return out;
}

/** A product's own page describes one product, even when it carries several Product blocks (group + variant). */
function onePerProductPage(list) {
  const items = list.filter((l) => l.type === "item");
  if (items.length < 2) return list;
  const [first, ...rest] = items;
  for (const other of rest) {
    for (const [k, v] of Object.entries(other)) if (empty(first[k]) && !empty(v)) first[k] = v;
    for (const n of other.reviewNotes || []) if (!first.reviewNotes.includes(n)) first.reviewNotes.push(n);
    for (const [k, v] of Object.entries(other.confidence || {})) if (!(k in first.confidence)) first.confidence[k] = v;
  }
  return list.filter((l) => l.type !== "item" || l === first);
}

function followLinks(html, pageUrl, follow) {
  if (!follow?.pattern) return [];
  const re = new RegExp(follow.pattern);
  const host = new URL(pageUrl).host;
  return extractLinks(html, pageUrl)
    .filter((u) => new URL(u).host === host && re.test(new URL(u).pathname))
    .slice(0, follow.max ?? 10);
}

function addUsage(total, u = {}) {
  for (const k of ["input_tokens", "output_tokens"]) total[k] = (total[k] || 0) + (u[k] || 0);
}

export const PHOTO_LICENSE = "Used with credit; ask us to remove";

/** JSON feed readers, by a source's "reader" (set in sources.json, carried onto the table row by id). */
const READERS = { "rcb-json": readRcbFeed };

/** A source that is a JSON feed: fetched once (robots.txt, delay, cache and User-Agent as for pages), no AI. */
async function readFeed(src, { fetcher, stats, s, now }) {
  const url = src.feed || src.url;
  const res = await fetcher.get(url);
  if (res.blocked) { stats.pagesBlocked++; s.errors.push("robots.txt disallows this feed"); return []; }
  if (res.status !== 200) { s.errors.push(`HTTP ${res.status}`); return []; }
  stats.pagesFetched++;
  s.pages++;
  let json;
  try { json = JSON.parse(res.body); } catch { s.errors.push(`${url} is not JSON`); return []; }
  const r = READERS[src.reader](json, { now });
  s.skippedPast = r.skippedPast;
  if (r.skippedInvalid) stats.warnings.push(`${src.id}: ${r.skippedInvalid} feed entries had no title or no readable date and were skipped.`);
  const listings = r.listings.filter((l) => !src.types || src.types.includes(l.type));
  for (const l of listings) {
    l.imageAllowed = src.imagesAllowed !== false;
    l.sourceId = src.id;
    if (src.name) l.sourceName = src.name;
  }
  s.found += listings.length;
  return listings;
}

/** Fetch one source and turn its pages into listings. Throws on any error the caller should record. */
async function scrapeSource(src, { fetcher, dryRun, extract, stats, s, today, now }) {
  if (src.reader) {
    if (!READERS[src.reader]) { s.errors.push(`unknown reader "${src.reader}"`); return []; }
    return readFeed(src, { fetcher, stats, s, now });
  }
  const out = [];
  const index = await fetcher.get(src.url);
  if (index.blocked) { stats.pagesBlocked++; s.errors.push("robots.txt disallows this page"); return out; }
  if (index.status !== 200) { s.errors.push(`HTTP ${index.status}`); return out; }

  const pages = [{ url: src.url, res: index, isIndex: true }];
  for (const u of followLinks(index.body, index.url || src.url, src.follow)) {
    try {
      const r = await fetcher.get(u);
      if (r.blocked) { stats.pagesBlocked++; continue; }
      if (r.status === 200) pages.push({ url: u, res: r, isIndex: false });
      else s.errors.push(`${u}: HTTP ${r.status}`);
    } catch (e) {
      s.errors.push(`${u}: ${e.message}`);
    }
  }

  for (const p of pages) {
    stats.pagesFetched++;
    s.pages++;
    const html = p.res.body;
    const meta = extractMeta(html);
    const sourceName = src.name || meta.siteName || new URL(p.url).host;
    const ctx = { pageUrl: p.url, sourceName };
    const ldObjects = extractJsonLd(html).filter((o) => kindOf(o));
    let fromLd = ldObjects.map((o) => fromJsonLd(o, ctx)).filter(Boolean)
      .filter((l) => !src.types || src.types.includes(l.type));
    if (!p.isIndex) fromLd = onePerProductPage(fromLd);
    let listings = fromLd;

    const wantsAi = src.ai !== false && !(p.isIndex && src.follow);
    if (wantsAi) {
      // JSON-LD answered the facts: send the model only its source text (for the description
      // and category). Otherwise send the readable page text.
      const text = fromLd.length
        ? ldObjects.map((o) => [o.name, o.description].filter((x) => typeof x === "string").join("\n")).join("\n\n")
        : htmlToText(html);
      if (dryRun) {
        stats.pagesNeedingAi++;
        stats.estimatedAiInputTokens += Math.ceil(Math.min(text.length, 60000) / 4) + 1000;
      } else if (!p.res.aiInputAllowed) {
        stats.warnings.push(`${p.url}: robots.txt Content-Signal says ai-input=no, so it was not sent to the AI.`);
      } else if (extract) {
        try {
          const r = await extract({ page: { url: p.url, sourceName, today, text, images: extractImages(html, p.url) }, hints: fromLd.map(({ reviewNotes, confidence, ...rest }) => rest) });
          if (r.cached) stats.aiCached++; else stats.aiCalls++;
          addUsage(stats.usage, r.usage);
          if (r.warning) stats.warnings.push(`${p.url}: ${r.warning}`);
          const ai = r.listings.filter((l) => !src.types || src.types.includes(l.type));
          listings = mergeListings(fromLd, ai);
        } catch (e) {
          if (e.fatal) throw e;
          stats.warnings.push(`${p.url}: AI call failed: ${e.message}`);
        }
      }
    }

    // Images: always the source page's own image, credited. images_allowed is a per-source
    // opt-out (say an owner asked us to remove their photos): then no image at all.
    const pageImage = meta.ogImage ? extractImages(html, p.url)[0] ?? null : null;
    const siteName = meta.siteName || src.name || new URL(p.url).host;
    const pageText = listings.length ? htmlToText(html) : "";
    for (const l of listings) {
      l.sourceId = src.id;
      if (src.imagesAllowed === false) {
        l.imageAllowed = false;
        if (l.image || pageImage) l.reviewNotes.push("Images from this source are switched off in the admin panel.");
        l.image = null;
        continue;
      }
      l.imageAllowed = true;
      // The main image of a page about this one listing.
      if (!l.image && pageImage && (listings.length === 1 || !p.isIndex)) { l.image = pageImage; l.imageFrom = "og:image"; }
      if (!l.image) continue;
      l.imageAlt = imageAlt(html, l.image, p.url);
      l.photoCredit = { author: l.imageCredit || statedPhotoCredit(pageText) || siteName, sourceUrl: p.url, license: PHOTO_LICENSE };
    }
    s.found += listings.length;
    out.push(...listings);
  }
  return out;
}

/**
 * @param {{sources: object[], fetcher: {get(url:string):Promise<any>}, geocoder: {geocode(a:string):Promise<any>}|null,
 *   now?: Date, dryRun: boolean, extract?: Function, log?: Function}} opts
 */
export async function runSources({ sources, fetcher, geocoder, now = new Date(), dryRun, extract, log = () => {}, photoFinder = null }) {
  const stats = {
    sources: [], failedSources: 0, pagesFetched: 0, pagesBlocked: 0, pagesNeedingAi: 0, aiCalls: 0, aiCached: 0,
    estimatedAiInputTokens: 0, found: 0, droppedPast: 0, droppedDuplicates: 0, geocoded: 0, readyForLive: 0, usage: {}, warnings: [], dropped: [],
    photos: { tried: 0, found: 0, stillNeedPhoto: 0, log: [] },
  };
  const today = new Date(now.getTime() + 2 * 3600e3).toISOString().slice(0, 10);
  const all = [];

  for (const src of sources) {
    if (!src.enabled) continue;
    const s = { id: src.id, pages: 0, found: 0, errors: [] };
    stats.sources.push(s);
    log(`[${src.id}] ${src.url}`);
    try {
      all.push(...(await scrapeSource(src, { fetcher, dryRun, extract, stats, s, today, now })));
    } catch (e) {
      if (e.fatal) throw e;
      s.errors.push(`source failed: ${e.message}`);
    }
    if (s.errors.length && !s.found) stats.failedSources++;
    stats.found += s.found;
  }

  // Drop past events, then duplicates.
  const upcoming = all.filter((l) => !isPastEvent(l, now));
  stats.droppedPast = all.length - upcoming.length;
  for (const l of all) if (!upcoming.includes(l)) stats.dropped.push({ title: l.title, source_url: l.sourceUrl, reason: "The event is in the past." });
  const unique = dedupe(upcoming);
  stats.droppedDuplicates = upcoming.length - unique.length;
  for (const l of upcoming) if (!unique.includes(l)) stats.dropped.push({ title: l.title, source_url: l.sourceUrl, reason: "Duplicate of another listing found in this run (same title, day and place)." });

  // Events with no image from their source: look for the official promo image on the event's own page.
  if (photoFinder) {
    try {
      const p = await photoFinder.findAll(unique);
      stats.photos.tried = p.tried;
      stats.photos.found = p.found;
      for (const x of p.results) {
        stats.photos.log.push(x.found ? `photo found: ${x.title} -> ${x.image} (${x.from}, ${x.size}) from ${x.page}` : `no photo: ${x.title} (${x.reason})`);
      }
    } catch (e) {
      if (e.fatal) throw e;
      stats.warnings.push(`Photo finder failed: ${e.message}`);
    }
  }

  // Finish each listing: photo credit, coordinates, the app's own check, the auto-live decision.
  for (const l of unique) {
    l.source = "scraped";
    l.reviewNotes = l.reviewNotes || [];
    l.confidence = l.confidence || {};
    if (!l.image) { l.photoCredit = null; if (!l.reviewNotes.includes("needs photo")) l.reviewNotes.push("needs photo"); }
    else if (!l.photoCredit) l.photoCredit = { author: l.sourceName, sourceUrl: l.sourceUrl, license: PHOTO_LICENSE };
    if (l.location?.name && l.location.lat == null && geocoder) {
      try {
        const g = await geocoder.geocode(l.location.name);
        if (g) {
          Object.assign(l.location, g);
          l.confidence.coordinates = "medium";
          l.reviewNotes.push("Map pin geocoded from the address with OpenStreetMap Nominatim. Check it on the map.");
          stats.geocoded++;
        }
      } catch (e) {
        stats.warnings.push(`Geocoding "${l.location.name}" failed: ${e.message}`);
      }
    }
    const res = checkListing(l);
    l.checkPassed = res.pass;
    l.lastFixes = res.fixes.map((f) => f.text);
    l.dedupeKey = dedupeKey(l);
    l.decision = decideStatus(l, { now, preview: true }); // before the AI moderator and the rows in Supabase
    if (l.decision.status === "live") stats.readyForLive++;
    if (l.decision.status === "needs_photo") stats.photos.stillNeedPhoto++;
  }
  return { listings: unique, stats };
}
