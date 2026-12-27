import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { braveSearch, searchProviderFromEnv, BRAVE_URL } from "../src/brave.js";
import { WebPhotoSearch, SearchBudget, webPhotoSearchFromEnv, aboutEvent, searchQueries, eventClues, dueForSearch } from "../src/photosearch.js";
import { PhotoFinder, PHOTO_FINDER_LICENSE } from "../src/photos.js";
import { backfillPhotos } from "../src/backfill.js";

// Fixture hosts end in .test: nothing here touches the network.
const SOURCES = [
  { id: "rcb-events", name: "Rwanda Convention Bureau", url: "https://rcb.rw/events", feed: "https://rcb.rw/api/cms/events", enabled: true, imagesAllowed: true },
  { id: "ticqet", name: "Ticqet", url: "https://www.ticqet.rw/", enabled: false, imagesAllowed: true, competitor: true },
];

function fakeFetcher(pages = {}, images = {}) {
  const got = [];
  return {
    got,
    async get(url) {
      got.push(url);
      const p = pages[url];
      return p == null ? { status: 404, url, body: "" } : { status: 200, url, body: p };
    },
    async getImageInfo(url) {
      got.push(url);
      const i = images[url];
      return i ? { status: 200, url, contentType: "image/jpeg", format: "jpeg", alpha: false, ...i } : { status: 404, url, contentType: "text/html" };
    },
  };
}

/** A search provider stand-in: result URLs by query (or one list for every query), every query recorded. */
function fakeProvider(results = {}) {
  const queries = [];
  return {
    queries,
    async search(q) {
      queries.push(q);
      return Array.isArray(results) ? results : results[q] ?? [];
    },
  };
}

const budget = (o = {}) => new SearchBudget({ perRun: 10, perMonth: 300, file: null, ...o });

const icae = (o = {}) => ({
  type: "event", title: "International Conference of Agricultural Economists (ICAE)", date: "2027-08-15T00:00:00+02:00",
  sourceName: "Rwanda Convention Bureau", sourceUrl: "https://rcb.rw/events", image: null, reviewNotes: ["needs photo"], confidence: {}, ...o,
});
const officialPage = ({ title = "ICAE 2027 | Kigali, Rwanda", text = "The 33rd ICAE takes place in Kigali, 15-21 August 2027.", img = "/media/icae-2027-poster.jpg", site = "IAAE" } = {}) =>
  `<html><head><title>${title}</title><meta property="og:site_name" content="${site}"><meta property="og:image" content="${img}"></head><body><h1>${text}</h1></body></html>`;

// ── the provider ───────────────────────────────────────────────────────────

test("key unset: no provider, no photo search, nothing is called", async () => {
  let called = 0;
  const fetchImpl = async () => { called++; return new Response("{}"); };
  assert.equal(searchProviderFromEnv({}, { fetchImpl }), null);
  assert.equal(searchProviderFromEnv({ BRAVE_SEARCH_API_KEY: "   " }, { fetchImpl }), null);
  const finder = new PhotoFinder({ fetcher: fakeFetcher(), sources: SOURCES });
  assert.equal(webPhotoSearchFromEnv({ env: {}, finder, fetchImpl, budget: budget() }), null);
  assert.equal(called, 0);
});

test("Brave: the key goes in X-Subscription-Token, only the result URLs come back", async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push({ url: new URL(url), headers: opts.headers });
    return new Response(JSON.stringify({ web: { results: [{ url: "https://a.test/", title: "A", description: "x" }, { url: "https://b.test/x", title: "B" }, { title: "no url" }] } }), { status: 200 });
  };
  const p = braveSearch({ apiKey: "k-123", fetchImpl, sleep: async () => {} });
  const urls = await p.search('"Some Event" 2027 Kigali', { count: 5 });
  assert.deepEqual(urls, ["https://a.test/", "https://b.test/x"]);
  const [{ url, headers }] = seen;
  assert.equal(url.origin + url.pathname, BRAVE_URL);
  assert.equal(url.searchParams.get("q"), '"Some Event" 2027 Kigali');
  assert.equal(url.searchParams.get("count"), "5");
  assert.equal(url.searchParams.get("result_filter"), "web");
  assert.equal(headers["X-Subscription-Token"], "k-123");
});

test("Brave: a rejected key or a used-up quota stops the search, and the key is never in the message", async () => {
  for (const status of [401, 422, 429]) {
    const p = braveSearch({ apiKey: "secret-key-xyz", fetchImpl: async () => new Response('{"error":{"code":"X"}}', { status }), sleep: async () => {} });
    await assert.rejects(p.search("q"), (e) => {
      assert.equal(e.stop, true);
      assert.ok(!e.message.includes("secret-key-xyz"));
      assert.match(e.message, new RegExp(String(status)));
      return true;
    });
  }
});

// ── what we search for and what counts as the event's page ─────────────────

test("queries: the quoted title with the year and Kigali, then the acronym", () => {
  assert.deepEqual(searchQueries(icae()), ['"International Conference of Agricultural Economists (ICAE)" 2027 Kigali', "ICAE 2027 Kigali"]);
  assert.deepEqual(searchQueries(icae({ title: 'Basketball Africa League "BAL" Playoffs 2027' })), ['"Basketball Africa League BAL Playoffs" 2027 Kigali', "BAL 2027 Kigali"]);
  assert.deepEqual(eventClues("9th International Business Conference on Mining (IBCM9)").acronyms, ["IBCM9"]);
  assert.deepEqual(eventClues("ACP-i Congress").acronyms, ["ACP-i"]);
  assert.deepEqual(searchQueries(icae({ title: "Annual Conference" })), [], "too generic to spend a search on");
  assert.deepEqual(searchQueries(icae({ date: null })), [], "no year, no search");
});

test("about the event: acronym or telling words, and the year", () => {
  const l = icae();
  assert.equal(aboutEvent(officialPage(), l), null);
  assert.equal(aboutEvent(officialPage({ title: "Home", text: "Agricultural Economists meet in Kigali in 2027" }), l), null, "telling words in the text count");
  assert.match(aboutEvent(officialPage({ title: "ICAE 2024 | New Delhi", text: "The 32nd ICAE in New Delhi, August 2024." }), l), /2027/);
  assert.match(aboutEvent(officialPage({ title: "IAAE home", text: "Our 2027 membership drive." }), l), /does not name/);
  assert.match(aboutEvent(officialPage({ title: "Kigali 2027", text: "the icae of economists" }), l), /does not name/, "a lower-case word is not the acronym, one word is not enough");
});

// ── the step ───────────────────────────────────────────────────────────────

test("results are filtered by the block lists before any page is fetched", async () => {
  const blocked = [
    "https://www.facebook.com/events/123", "https://www.newtimes.co.rw/article/icae-2027", "https://www.eventbrite.com/e/icae-2027",
    "https://rcb.rw/events/icae", "https://www.ticqet.rw/icae", "https://news.test/tag/icae/", "http://plain-http.test/icae",
    "https://en.wikipedia.org/wiki/ICAE", "https://iaae-agecon.test/icae-2027-brochure.pdf",
  ];
  // Only the top 5 of a search are used: the title search gives 5 blocked ones, the acronym search the rest.
  const provider = fakeProvider({
    '"International Conference of Agricultural Economists (ICAE)" 2027 Kigali': blocked.slice(0, 5),
    "ICAE 2027 Kigali": [...blocked.slice(5), "https://iaae-agecon.test/icae-2027/"],
  });
  const f = fakeFetcher({ "https://iaae-agecon.test/icae-2027/": officialPage() }, { "https://iaae-agecon.test/media/icae-2027-poster.jpg": { width: 1600, height: 900 } });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const l = icae();
  const r = await new WebPhotoSearch({ provider, finder, budget: budget() }).findAll([l]);
  assert.equal(r.found, 1);
  assert.deepEqual(f.got.filter((u) => !u.endsWith(".jpg")), ["https://iaae-agecon.test/icae-2027/"], "no blocked page is ever fetched");
  assert.equal(provider.queries.length, 2);
});

test("only the top 5 results are used, and a domain named after the event is tried first", async () => {
  const provider = fakeProvider(["https://one.test/", "https://two.test/", "https://three.test/", "https://four.test/", "https://icae2027.test/", "https://six-icae.test/"]);
  const f = fakeFetcher();
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  await new WebPhotoSearch({ provider, finder, budget: budget({ perRun: 1 }) }).findAll([icae()]);
  assert.equal(f.got[0], "https://icae2027.test/");
  assert.ok(!f.got.includes("https://six-icae.test/"), "the 6th result is never looked at");
  assert.ok(f.got.length <= 3, "at most 3 pages per search");
});

test("a page that does not name the event, or names another year, is refused", async () => {
  const pages = {
    "https://icae.test/2024/": officialPage({ title: "ICAE 2024 | New Delhi", text: "ICAE in New Delhi, 2024", img: "/a.jpg" }),
    "https://farm-news.test/": officialPage({ title: "Farm prices 2027", text: "Prices in 2027", img: "/b.jpg" }),
  };
  const f = fakeFetcher(pages, { "https://icae.test/a.jpg": { width: 1600, height: 900 }, "https://farm-news.test/b.jpg": { width: 1600, height: 900 } });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const l = icae();
  const r = await new WebPhotoSearch({ provider: fakeProvider(Object.keys(pages)), finder, budget: budget() }).findAll([l]);
  assert.equal(r.found, 0);
  assert.equal(l.image, null);
  assert.ok(!f.got.some((u) => u.endsWith(".jpg")), "no image is even looked at");
  const reason = r.results[0].reason;
  assert.match(reason, /web search/);
  assert.ok(!/https?:\/\//.test(reason), "the reason (stored in check_result) keeps no search result address");
});

test("a good page: the existing image checks run, and the photo is credited to the organiser's page", async () => {
  const provider = fakeProvider(["https://iaae-agecon.test/icae-2027/"]);
  const html = officialPage({ img: "/wp-content/uploads/iaae-logo.png" }).replace("</head>", '<meta name="twitter:image" content="https://iaae-agecon.test/media/delegates.jpg"></head>');
  const f = fakeFetcher({ "https://iaae-agecon.test/icae-2027/": html }, { "https://iaae-agecon.test/media/delegates.jpg": { width: 1200, height: 800 } });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const l = icae();
  const r = await new WebPhotoSearch({ provider, finder, budget: budget() }).findAll([l]);
  assert.equal(r.found, 1);
  assert.equal(l.image, "https://iaae-agecon.test/media/delegates.jpg", "the logo og:image is refused, the twitter:image is used");
  assert.deepEqual(l.photoCredit, { author: "IAAE", license: PHOTO_FINDER_LICENSE, licenseUrl: null, sourceUrl: "https://iaae-agecon.test/icae-2027/" });
  assert.equal(r.results[0].searched, true);
  assert.equal(r.results[0].via, "web search");
});

test("dedupe: an image another listing already shows is refused", async () => {
  const provider = fakeProvider(["https://iaae-agecon.test/icae-2027/"]);
  const f = fakeFetcher({ "https://iaae-agecon.test/icae-2027/": officialPage() }, { "https://iaae-agecon.test/media/icae-2027-poster.jpg": { width: 1600, height: 900 } });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const taken = new Map([["iaae-agecon.test/media/icae-2027-poster.jpg", "Another event"]]);
  const r = await new WebPhotoSearch({ provider, finder, budget: budget() }).findAll([icae()], { taken });
  assert.equal(r.found, 0);
  assert.match(r.results[0].reason, /already used by "Another event"/);
});

// ── budget ─────────────────────────────────────────────────────────────────

test("budget: at most 10 searches a run, whatever the number of events", async () => {
  const provider = fakeProvider([]);
  const finder = new PhotoFinder({ fetcher: fakeFetcher(), sources: SOURCES });
  const events = Array.from({ length: 15 }, (_, i) => icae({ title: `Kigali Mining Investment Week ${i}` }));
  const r = await new WebPhotoSearch({ provider, finder, budget: budget() }).findAll(events);
  assert.equal(provider.queries.length, 10);
  assert.equal(r.results.filter((x) => x.searched).length, 10);
  assert.match(r.results.at(-1).reason, /budget/);
});

test("budget: the monthly count is kept in a file and stops searches once reached; a new month starts again", () => {
  const file = join(mkdtempSync(join(tmpdir(), "ws-")), "usage.json");
  writeFileSync(file, JSON.stringify({ month: "2027-01", queries: 299 }));
  const jan = new SearchBudget({ perRun: 10, perMonth: 300, file, now: () => new Date("2027-01-20T10:00:00Z") });
  assert.equal(jan.take(), true);
  assert.equal(jan.take(), false);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { month: "2027-01", queries: 300 });
  const feb = new SearchBudget({ perRun: 10, perMonth: 300, file, now: () => new Date("2027-02-01T10:00:00Z") });
  assert.equal(feb.take(), true);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { month: "2027-02", queries: 1 });
});

test("a rejected key stops the search for the rest of the run", async () => {
  let n = 0;
  const provider = { async search() { n++; throw Object.assign(new Error("Brave Search rejected the API key (HTTP 422)."), { stop: true }); } };
  const finder = new PhotoFinder({ fetcher: fakeFetcher(), sources: SOURCES });
  const ws = new WebPhotoSearch({ provider, finder, budget: budget() });
  const r = await ws.findAll([icae(), icae({ title: "Kigali Mining Investment Week" })]);
  assert.equal(n, 1);
  assert.equal(ws.stopped, "Brave Search rejected the API key (HTTP 422).");
  assert.equal(r.results[1].searched, false);
});

// ── in the backfill: once per listing every 7 days ─────────────────────────

const now = new Date("2026-12-27T12:00:00+02:00");
const daysAgo = (d) => new Date(now.getTime() - d * 24 * 3600e3).toISOString();
const row = (i, photoSearch) => ({
  id: `s-${i}`, type: "event", category: "Business & tech", title: i === 1 ? "International Conference of Agricultural Economists (ICAE)" : `Kigali Mining Investment Week ${i}`,
  description: "A conference.", starts_at: "2027-08-15T00:00:00+02:00", ends_at: null, address: "Kigali Convention Centre", lat: -1.95, lng: 30.09, price: null,
  source_name: "Rwanda Convention Bureau", source_url: "https://rcb.rw/events", updated_at: daysAgo(30),
  check_result: { pass: false, fixes: ["The source page has no image for this listing."], flags: ["The source page has no image for this listing."], ...(photoSearch ? { photoSearch } : {}) },
});
function fakeSupabase(needsPhoto) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || "GET";
    calls.push({ url: u, method, body: opts.body ? JSON.parse(opts.body) : null });
    if (method === "GET" && u.includes("status=eq.needs_photo")) return new Response(JSON.stringify(needsPhoto), { status: 200 });
    if (method === "GET") return new Response("[]", { status: 200 });
    return new Response(null, { status: 204 });
  };
  return { fetchImpl, patches: () => calls.filter((c) => c.method === "PATCH") };
}

test("due for a search: never searched, or the last search 7 days ago or more", () => {
  assert.equal(dueForSearch({ check_result: {} }, now), true);
  assert.equal(dueForSearch({ check_result: { photoSearch: { at: daysAgo(1) } } }, now), true, "a plain finder try does not count");
  assert.equal(dueForSearch({ check_result: { photoSearch: { webAt: daysAgo(3) } } }, now), false);
  assert.equal(dueForSearch({ check_result: { photoSearch: { webAt: daysAgo(7) } } }, now), true);
});

test("backfill: a listing searched in the last 7 days is not searched again; the search time is kept", async () => {
  const sb = fakeSupabase([row(2, { at: daysAgo(3), found: false, webAt: daysAgo(3) }), row(3, { at: daysAgo(8), found: false, webAt: daysAgo(8) }), row(4)]);
  const provider = fakeProvider([]);
  const finder = new PhotoFinder({ fetcher: fakeFetcher(), sources: SOURCES });
  const webSearch = new WebPhotoSearch({ provider, finder, budget: budget() });
  const r = await backfillPhotos({ url: "https://x.supabase.co", key: "sb_secret_x", fetchImpl: sb.fetchImpl, now, finder, retryHours: 24, webSearch });
  assert.deepEqual(provider.queries.map((q) => q.match(/Week (\d)/)[1]), ["4", "3"], "s-2 was searched 3 days ago; never searched first");
  const byId = Object.fromEntries(sb.patches().map((p) => [p.url.match(/id=eq\.(s-\d)/)[1], p.body.check_result.photoSearch]));
  assert.equal(byId["s-2"].webAt, daysAgo(3), "an earlier search time is carried over");
  assert.equal(byId["s-3"].webAt, now.toISOString());
  assert.equal(byId["s-4"].webAt, now.toISOString());
  assert.equal(r.webSearch.queries, 2);
});

test("backfill: a photo found by web search is stored with credit and the search time", async () => {
  const sb = fakeSupabase([row(1)]);
  const provider = fakeProvider(["https://iaae-agecon.test/icae-2027/"]);
  const f = fakeFetcher({ "https://iaae-agecon.test/icae-2027/": officialPage() }, { "https://iaae-agecon.test/media/icae-2027-poster.jpg": { width: 1600, height: 900 } });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const webSearch = new WebPhotoSearch({ provider, finder, budget: budget() });
  const r = await backfillPhotos({ url: "https://x.supabase.co", key: "sb_secret_x", fetchImpl: sb.fetchImpl, now, finder, webSearch });
  const [p] = sb.patches();
  assert.equal(p.body.image, "https://iaae-agecon.test/media/icae-2027-poster.jpg");
  assert.equal(p.body.photo_credit.sourceUrl, "https://iaae-agecon.test/icae-2027/");
  assert.equal(p.body.check_result.photoSearch.webAt, now.toISOString());
  assert.equal(p.body.check_result.photoSearch.via, "web search");
  assert.equal(r.found, 1);
  assert.ok(r.log.some((x) => /via web search/.test(x)));
});

test("backfill without web search (no key) never asks a provider and keeps the old behaviour", async () => {
  const sb = fakeSupabase([row(4)]);
  const finder = new PhotoFinder({ fetcher: fakeFetcher(), sources: SOURCES });
  const r = await backfillPhotos({ url: "https://x.supabase.co", key: "sb_secret_x", fetchImpl: sb.fetchImpl, now, finder });
  const [p] = sb.patches();
  assert.equal(p.body.check_result.photoSearch.webAt, undefined);
  assert.equal(r.webSearch, null);
});
