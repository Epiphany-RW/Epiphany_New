import { test } from "node:test";
import assert from "node:assert/strict";
import { runSources, mergeListings } from "../src/pipeline.js";

const now = new Date("2026-12-10T12:00:00+02:00");
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const PAGES = {
  "https://a.rw/events": `<html><head><meta property="og:site_name" content="A RW"></head><body>
    ${ld([
      { "@type": "SportsEvent", name: "Kigali Peace Run 2027", startDate: "2027-05-10T07:00", description: "A run through Kigali for everyone who loves running, families included.", image: "https://a.rw/run.jpg", location: { name: "Amahoro Stadium", geo: { latitude: -1.955, longitude: 30.118 } }, isAccessibleForFree: true },
      { "@type": "MusicEvent", name: "Old Concert", startDate: "2025-01-01T20:00" },
    ])}
    <a href="/p/1">1</a><a href="/p/2">2</a><a href="/p/3">3</a><a href="/about">About</a></body></html>`,
  "https://a.rw/p/1": `<html>${ld({ "@type": "Product", name: "Woven basket", offers: { price: "15000", priceCurrency: "RWF" } })}</html>`,
  "https://a.rw/p/2": `<html>${ld({ "@type": "Product", name: "Woven basket", offers: { price: "15000", priceCurrency: "RWF" } })}</html>`,
  "https://a.rw/p/3": `<html>${ld({ "@type": "Product", name: "Clay pot" })}</html>`,
  "https://c.rw/show": `<html><head><meta property="og:image" content="/poster.jpg"><meta property="og:image:alt" content="Poster for Umuganura Night"><meta property="og:site_name" content="C Venue"></head><body>
    ${ld({ "@type": "MusicEvent", name: "Umuganura Night 2027", startDate: "2027-08-06T19:00", description: "Traditional music and dance for the harvest festival.", location: { name: "C Venue, Kigali" } })}
    <p>Photo: Jean Bosco</p></body></html>`,
  "https://b.rw/": `<html><body><p>Tour 2027, 20 - 28 Feb 2027, Kigali.</p><img src="/t.jpg"></body></html>`,
};

function fakeFetcher(aiInputAllowed = true) {
  const got = [];
  return {
    got,
    async get(url) {
      got.push(url);
      const body = PAGES[url];
      return body == null ? { status: 404, url, body: "", aiInputAllowed } : { status: 200, url, body, aiInputAllowed };
    },
  };
}
const geocoder = { async geocode() { return null; } };

test("dry run: JSON-LD only, past events dropped, follow limit kept, duplicates merged", async () => {
  const fetcher = fakeFetcher();
  const sources = [{ id: "a", name: "A RW", url: "https://a.rw/events", enabled: true, follow: { pattern: "/p/[0-9]+$", max: 2 } }];
  const r = await runSources({ sources, fetcher, geocoder, now, dryRun: true });
  const titles = r.listings.map((l) => l.title).sort();
  assert.deepEqual(titles, ["Kigali Peace Run 2027", "Woven basket"]);
  assert.ok(!fetcher.got.includes("https://a.rw/p/3"));
  assert.equal(r.stats.droppedPast, 1);
  assert.equal(r.stats.droppedDuplicates, 1);
});

test("the source page's own image is used, credited to the site, with the page link", async () => {
  const sources = [{ id: "a", name: "A RW", url: "https://a.rw/events", enabled: true, follow: { pattern: "/p/[0-9]+$", max: 2 } }];
  const r = await runSources({ sources, fetcher: fakeFetcher(), geocoder, now, dryRun: true });
  const run = r.listings.find((l) => l.type === "event");
  assert.equal(run.image, "https://a.rw/run.jpg");
  assert.equal(run.imageAllowed, true);
  assert.deepEqual(run.photoCredit, { author: "A RW", sourceUrl: "https://a.rw/events", license: "Used with credit; ask us to remove" });
  const basket = r.listings.find((l) => l.type === "item");
  assert.equal(basket.image, null, "no image anywhere on that page");
  assert.ok(basket.reviewNotes.includes("needs photo"));
  assert.equal(basket.decision.status, "needs_photo", "an item needs no place; it has a sure price but no image");
});

test("a page about one listing falls back to its og:image, with the photographer the page names and the alt text", async () => {
  const sources = [{ id: "c", name: "C Venue", url: "https://c.rw/show", enabled: true }];
  const r = await runSources({ sources, fetcher: fakeFetcher(), geocoder, now, dryRun: true });
  assert.equal(r.listings.length, 1);
  const l = r.listings[0];
  assert.equal(l.image, "https://c.rw/poster.jpg");
  assert.equal(l.imageFrom, "og:image");
  assert.equal(l.imageAlt, "Poster for Umuganura Night");
  assert.deepEqual(l.photoCredit, { author: "Jean Bosco", sourceUrl: "https://c.rw/show", license: "Used with credit; ask us to remove" });
});

test("images_allowed false (an admin opt-out): no image at all, and the listing needs a photo", async () => {
  const sources = [{ id: "a", name: "A RW", url: "https://a.rw/events", enabled: true, imagesAllowed: false }];
  const r = await runSources({ sources, fetcher: fakeFetcher(), geocoder, now, dryRun: true });
  const run = r.listings.find((l) => l.type === "event");
  assert.equal(run.image, null);
  assert.equal(run.photoCredit, null);
  assert.equal(run.imageAllowed, false);
  assert.equal(run.decision.status, "needs_photo");
  assert.match(run.decision.reasons[0], /switched off/);
});

test("drops are logged with the reason", async () => {
  const sources = [{ id: "a", name: "A RW", url: "https://a.rw/events", enabled: true, follow: { pattern: "/p/[0-9]+$", max: 2 } }];
  const r = await runSources({ sources, fetcher: fakeFetcher(), geocoder, now, dryRun: true });
  assert.ok(r.stats.dropped.some((d) => d.title === "Old Concert" && /past/.test(d.reason)));
  assert.ok(r.stats.dropped.some((d) => d.title === "Woven basket" && /Duplicate/.test(d.reason)));
});

test("one failing source does not stop the others", async () => {
  const fetcher = {
    async get(url) {
      if (url.startsWith("https://boom.rw")) return { status: 200, url, get body() { throw new Error("parser blew up"); }, aiInputAllowed: true };
      return { status: 200, url, body: PAGES[url] ?? "", aiInputAllowed: true };
    },
  };
  const sources = [
    { id: "boom", url: "https://boom.rw/", enabled: true },
    { id: "a", name: "A RW", url: "https://a.rw/events", enabled: true },
  ];
  const r = await runSources({ sources, fetcher, geocoder, now, dryRun: true });
  assert.ok(r.stats.sources.find((s) => s.id === "boom").errors.some((e) => /parser blew up/.test(e)));
  assert.ok(r.listings.some((l) => l.title === "Kigali Peace Run 2027"));
  assert.equal(r.stats.failedSources, 1);
});

test("disabled sources are not fetched", async () => {
  const fetcher = fakeFetcher();
  await runSources({ sources: [{ id: "x", url: "https://a.rw/events", enabled: false }], fetcher, geocoder, now, dryRun: true });
  assert.equal(fetcher.got.length, 0);
});

test("with AI on, pages without JSON-LD go to Claude; dry run never calls it", async () => {
  let calls = 0;
  const extract = async ({ page }) => {
    calls++;
    return { listings: [{ type: "event", category: "Sports", title: "Tour 2027", description: "Eight days of road cycling across Rwanda for fans.", date: "2027-02-20T00:00:00+02:00", dateOnly: true, endsAt: "2027-02-28T23:59:00+02:00", location: { name: "Kigali", lat: null, lng: null }, image: "https://b.rw/t.jpg", price: null, sourceName: "B", sourceUrl: page.url, reviewNotes: [], confidence: {} }], usage: { input_tokens: 10, output_tokens: 5 } };
  };
  const sources = [{ id: "b", name: "B", url: "https://b.rw/", enabled: true }];
  const dry = await runSources({ sources, fetcher: fakeFetcher(), geocoder, now, dryRun: true, extract });
  assert.equal(calls, 0);
  assert.equal(dry.stats.pagesNeedingAi, 1);
  const live = await runSources({ sources, fetcher: fakeFetcher(), geocoder, now, dryRun: false, extract });
  assert.equal(calls, 1);
  assert.equal(live.listings[0].title, "Tour 2027");
  assert.equal(live.stats.usage.input_tokens, 10);
});

test("a site that says ai-input=no is never sent to Claude", async () => {
  let calls = 0;
  const extract = async () => { calls++; return { listings: [], usage: {} }; };
  const sources = [{ id: "b", name: "B", url: "https://b.rw/", enabled: true }];
  const r = await runSources({ sources, fetcher: fakeFetcher(false), geocoder, now, dryRun: false, extract });
  assert.equal(calls, 0);
  assert.ok(r.stats.warnings.some((w) => /ai-input/.test(w)));
});

test("JSON-LD values win over AI values when both exist", () => {
  const fromLd = [{ title: "Woven basket", price: 15000, description: "Excerpt.", image: null, reviewNotes: ["x"], confidence: { price: "high" } }];
  const fromAi = [{ title: "Woven Basket", price: 99, description: "Our words.", image: "https://i", category: "Crafts & art", reviewNotes: ["y"], confidence: { price: "low" } }];
  const [m] = mergeListings(fromLd, fromAi);
  assert.equal(m.price, 15000);
  assert.equal(m.image, "https://i");
  assert.equal(m.description, "Our words.");
  assert.equal(m.category, "Crafts & art");
});

test("a followed product page yields one item even if it has several Product blocks", async () => {
  const pages = {
    "https://s.rw/shop": `<a href="/products/zubita">z</a>`,
    "https://s.rw/products/zubita": `<html>${ld({ "@type": "ProductGroup", name: "Zubita Woven Ornament, Teal", description: "A woven sisal ornament made by artisans in Rwanda." })}${ld({ "@type": "Product", name: "Zubita Ornament - Teal", image: "https://s.rw/z.jpg" })}</html>`,
  };
  const fetcher = { async get(url) { return { status: 200, url, body: pages[url] ?? "", aiInputAllowed: true }; } };
  const r = await runSources({ sources: [{ id: "s", name: "S", url: "https://s.rw/shop", enabled: true, imagesAllowed: true, types: ["item"], follow: { pattern: "^/products/", max: 5 } }], fetcher, geocoder, now, dryRun: true });
  assert.equal(r.listings.length, 1);
  assert.equal(r.listings[0].title, "Zubita Woven Ornament, Teal");
  assert.equal(r.listings[0].image, "https://s.rw/z.jpg");
});

test("when JSON-LD already has the listing, Claude gets only its source text, not the whole page", async () => {
  const pages = {
    "https://q.rw/product/beans/": `<html><body><p>${"Menu and footer text. ".repeat(500)}</p>${ld({ "@type": "Product", name: "Light roast beans", description: "Washed Bourbon beans from Rwandan women farmers, roasted in Kigali." })}</body></html>`,
  };
  const fetcher = { async get(url) { return { status: 200, url, body: pages[url], aiInputAllowed: true }; } };
  let sent = null;
  const extract = async ({ page }) => { sent = page.text; return { listings: [], usage: {} }; };
  const sources = [{ id: "q", name: "Q", url: "https://q.rw/product/beans/", enabled: true }];
  const dry = await runSources({ sources, fetcher, geocoder, now, dryRun: true });
  assert.equal(dry.stats.pagesNeedingAi, 1);
  assert.ok(dry.stats.estimatedAiInputTokens < 1200);
  await runSources({ sources, fetcher, geocoder, now, dryRun: false, extract });
  assert.match(sent, /Washed Bourbon beans/);
  assert.doesNotMatch(sent, /Menu and footer/);
});

// ── photo finder in the run ─────────────────────────────────────────────────
import { PhotoFinder } from "../src/photos.js";

const RCB_FEED = {
  items: [
    { id: 1, title: "Africa Health ExCon 2027", description: "Health expo.", date: "2027-06-15", location: "KCC", website: "https://africahealthexcon.com/" },
    { id: 2, title: "Basketball Africa League 2027", description: "Season games.", date: "2027-05-01", location: "BK Arena", website: "https://bal.nba.com/" },
    { id: 3, title: "World Congress of Things", description: "A congress.", date: "2027-03-10", location: "KCC", website: "" },
  ],
};
const PHOTO_PAGES = {
  "https://rcb.rw/api/cms/events": JSON.stringify(RCB_FEED),
  "https://africahealthexcon.com/": `<meta property="og:site_name" content="Africa Health ExCon"><meta property="og:image" content="https://africahealthexcon.com/hall.jpg">`,
  "https://bal.nba.com/": `<meta property="og:site_name" content="BAL"><meta property="og:image" content="https://bal.nba.com/court.jpg">`,
};
function photoFetcher() {
  const got = [];
  return {
    got,
    async get(url) { got.push(url); const b = PHOTO_PAGES[url]; return b == null ? { status: 404, url, body: "" } : { status: 200, url, body: b, aiInputAllowed: true }; },
    async getImageInfo(url) { got.push(url); return { status: 200, url, contentType: "image/jpeg", format: "jpeg", width: 1600, height: 900, alpha: false }; },
  };
}
const rcbSource = { id: "rcb-events", name: "Rwanda Convention Bureau", url: "https://rcb.rw/events", reader: "rcb-json", feed: "https://rcb.rw/api/cms/events", types: ["event"], enabled: true, imagesAllowed: true };

test("photo finder: a calendar event gets its own site's image and leaves Needs a photo; month-only dates stay held", async () => {
  const fetcher = photoFetcher();
  const photoFinder = new PhotoFinder({ fetcher, sources: [rcbSource] });
  const r = await runSources({ sources: [rcbSource], fetcher, geocoder, now, dryRun: true, photoFinder });
  const by = (t) => r.listings.find((l) => l.title.startsWith(t));
  const ahe = by("Africa Health");
  assert.equal(ahe.image, "https://africahealthexcon.com/hall.jpg");
  assert.equal(ahe.photoCredit.sourceUrl, "https://africahealthexcon.com/");
  assert.equal(ahe.decision.status, "pending_review", "copied description: still reviewed, but no longer needs a photo");
  const bal = by("Basketball");
  assert.equal(bal.image, "https://bal.nba.com/court.jpg");
  assert.equal(bal.decision.status, "pending_review");
  assert.ok(bal.decision.reasons.some((x) => /only the month/.test(x)), "month-only date still held");
  const congress = by("World Congress");
  assert.equal(congress.image, null);
  assert.equal(congress.decision.status, "needs_photo");
  assert.equal(r.stats.photos.found, 2);
  assert.equal(r.stats.photos.stillNeedPhoto, 1);
  assert.ok(r.stats.photos.log.some((x) => x.includes("https://africahealthexcon.com/hall.jpg")));
});

test("without a photo finder the run is unchanged: calendar events need a photo", async () => {
  const r = await runSources({ sources: [rcbSource], fetcher: photoFetcher(), geocoder, now, dryRun: true });
  assert.ok(r.listings.every((l) => l.decision.status === "needs_photo"));
  assert.equal(r.stats.photos.found, 0);
  assert.equal(r.stats.photos.stillNeedPhoto, 3);
});
