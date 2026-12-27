import { test } from "node:test";
import assert from "node:assert/strict";
import { backfillPhotos, pickForBackfill } from "../src/backfill.js";
import { PhotoFinder, PHOTO_FINDER_LICENSE } from "../src/photos.js";

const now = new Date("2026-12-27T12:00:00+02:00");
const hoursAgo = (h) => new Date(now.getTime() - h * 3600e3).toISOString();

const row = (i, o = {}) => ({
  id: `s-${i}`, type: "event", category: "Business & tech", title: `Conference ${i}`, description: "A conference.",
  starts_at: "2027-06-15T00:00:00+02:00", ends_at: null, address: "Kigali Convention Centre", lat: -1.95, lng: 30.09, price: null,
  source_name: "Rwanda Convention Bureau", source_url: `https://conf${i}.org/`, updated_at: hoursAgo(100 - i),
  check_result: { pass: false, fixes: ["The source page has no image for this listing.", "Not checked by the AI moderator."], flags: ["The source page has no image for this listing.", "Not checked by the AI moderator."] },
  ...o,
});

/** Supabase stand-in: needs_photo rows, rows with images, and every PATCH recorded. */
function fakeSupabase({ needsPhoto = [], withImages = [] } = {}) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || "GET";
    calls.push({ url: u, method, body: opts.body ? JSON.parse(opts.body) : null });
    if (method === "GET" && u.includes("status=eq.needs_photo")) return new Response(JSON.stringify(needsPhoto), { status: 200 });
    if (method === "GET" && u.includes("image=not.is.null")) return new Response(JSON.stringify(u.includes("offset=0") ? withImages : []), { status: 200 });
    return new Response(null, { status: 204 });
  };
  return { calls, fetchImpl, patches: () => calls.filter((c) => c.method === "PATCH") };
}

const stubFinder = () => {
  const asked = [];
  return {
    asked,
    async findAll(listings) {
      asked.push(...listings.map((l) => l.title));
      return { tried: listings.length, found: 0, notFound: listings.length, results: listings.map((l) => ({ title: l.title, listing: l, found: false, reason: "no og:image" })) };
    },
  };
};
const opts = (sb, extra = {}) => ({ url: "https://x.supabase.co", key: "sb_secret_x", fetchImpl: sb.fetchImpl, now, ...extra });

test("backfill limit: at most 20 rows a run, the longest-waiting first", async () => {
  const sb = fakeSupabase({ needsPhoto: Array.from({ length: 30 }, (_, i) => row(i)) });
  const finder = stubFinder();
  const r = await backfillPhotos(opts(sb, { finder }));
  assert.equal(finder.asked.length, 20);
  assert.equal(r.tried, 20);
  assert.equal(sb.patches().length, 20, "each tried row records when it was tried");
  assert.equal(finder.asked[0], "Conference 0", "oldest first");
  assert.ok(sb.calls[0].url.includes("status=eq.needs_photo") && sb.calls[0].url.includes("source=eq.scraped"));
});

test("backfill: a row tried less than 24 hours ago is not tried again; past events are left alone", () => {
  const rows = [
    row(1, { check_result: { flags: [], fixes: [], photoSearch: { at: hoursAgo(2), found: false } } }),
    row(2, { check_result: { flags: [], fixes: [], photoSearch: { at: hoursAgo(30), found: false } } }),
    row(3),
    row(4, { starts_at: "2026-11-01T00:00:00+02:00" }),
  ];
  const { picked, skippedRecent, upcoming } = pickForBackfill(rows, { now, limit: 20, retryHours: 24 });
  assert.equal(upcoming, 3, "the past one is not counted as waiting");
  assert.deepEqual(picked.map((x) => x.id), ["s-3", "s-2"], "never tried first, then the one tried longest ago");
  assert.equal(skippedRecent, 1);
});

test("backfill: not found records the try in check_result and keeps the reasons", async () => {
  const sb = fakeSupabase({ needsPhoto: [row(1)] });
  await backfillPhotos(opts(sb, { finder: stubFinder() }));
  const [p] = sb.patches();
  assert.match(p.url, /id=eq\.s-1/);
  assert.deepEqual(Object.keys(p.body), ["check_result"], "status, image and everything else untouched");
  assert.deepEqual(p.body.check_result.flags, row(1).check_result.flags);
  assert.equal(p.body.check_result.photoSearch.at, now.toISOString());
  assert.equal(p.body.check_result.photoSearch.found, false);
  assert.match(p.body.check_result.photoSearch.reason, /og:image/);
});

function siteFetcher(pages) {
  return {
    async get(url) { const b = pages[url]; return b == null ? { status: 404, url, body: "" } : { status: 200, url, body: b }; },
    async getImageInfo(url) { return { status: 200, url, contentType: "image/jpeg", format: "jpeg", width: 1600, height: 900, alpha: false }; },
  };
}
const site = (img) => `<meta property="og:site_name" content="Conf Org"><meta property="og:image" content="${img}">`;

test("backfill: a found photo is stored with credit, checked by the moderator, and goes live only when nothing else is open", async () => {
  const sb = fakeSupabase({ needsPhoto: [row(1)] });
  const finder = new PhotoFinder({ fetcher: siteFetcher({ "https://conf1.org/": site("https://conf1.org/hall.jpg") }) });
  const seen = [];
  const moderate = async (l) => { seen.push(l.image); return { verdict: "ok", reasons: [], confidence: "high" }; };
  const r = await backfillPhotos(opts(sb, { finder, moderate }));
  const [p] = sb.patches();
  assert.equal(p.body.image, "https://conf1.org/hall.jpg");
  assert.deepEqual(p.body.photo_credit, { author: "Conf Org", license: PHOTO_FINDER_LICENSE, licenseUrl: null, sourceUrl: "https://conf1.org/" });
  assert.equal(p.body.status, "live");
  assert.deepEqual(p.body.check_result.flags, []);
  assert.equal(p.body.check_result.photoSearch.found, true);
  assert.deepEqual(seen, ["https://conf1.org/hall.jpg"], "the moderator sees the new image");
  assert.equal(r.found, 1);
});

test("backfill: other open reasons (copied text, month-only date) keep it in review; no moderator means review", async () => {
  const flags = ["The source page has no image for this listing.", "Check the date: the source gives only the month (May 2027). 1 May is a placeholder, not the real day; set the real date before it goes live.", "The description is copied from the source, not written in our own words.", "AI moderator: old flag about the missing image."];
  const sb = fakeSupabase({ needsPhoto: [row(1, { starts_at: "2027-05-01T00:00:00+02:00", check_result: { pass: false, fixes: flags, flags } })] });
  const finder = new PhotoFinder({ fetcher: siteFetcher({ "https://conf1.org/": site("https://conf1.org/hall.jpg") }) });
  await backfillPhotos(opts(sb, { finder }));
  const [p] = sb.patches();
  assert.equal(p.body.status, "pending_review");
  assert.deepEqual(p.body.check_result.flags, [flags[1], flags[2], "Not checked by the AI moderator."]);
});

test("backfill: auto-live off sends a clean one to review", async () => {
  const sb = fakeSupabase({ needsPhoto: [row(1)] });
  const finder = new PhotoFinder({ fetcher: siteFetcher({ "https://conf1.org/": site("https://conf1.org/hall.jpg") }) });
  await backfillPhotos(opts(sb, { finder, autoLive: false, moderate: async () => ({ verdict: "ok", reasons: [], confidence: "high" }) }));
  assert.equal(sb.patches()[0].body.status, "pending_review");
});

test("backfill dedupe: an image another listing in Supabase shows is not used", async () => {
  const sb = fakeSupabase({ needsPhoto: [row(1)], withImages: [{ id: "e-9", title: "Another Event", image: "https://conf1.org/hall.jpg" }] });
  const finder = new PhotoFinder({ fetcher: siteFetcher({ "https://conf1.org/": site("https://conf1.org/hall.jpg") }) });
  const r = await backfillPhotos(opts(sb, { finder }));
  const [p] = sb.patches();
  assert.deepEqual(Object.keys(p.body), ["check_result"]);
  assert.match(p.body.check_result.photoSearch.reason, /already used by "Another Event"/);
  assert.equal(r.found, 0);
});
