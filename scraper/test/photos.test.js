import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageSize } from "../src/imagesize.js";
import { PhotoFinder, pickImageUrls, judgeImage, neverReason, imageKey, PHOTO_FINDER_LICENSE } from "../src/photos.js";
import { Fetcher } from "../src/fetcher.js";

// The first bytes of real image formats, enough to read the size from the header.
function png(width, height, { colorType = 2, tRNS = false } = {}) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; // bit depth
  ihdr[17] = colorType; // 2 RGB, 6 RGBA, 4 grey+alpha, 3 palette
  const chunks = [sig, ihdr];
  if (tRNS) {
    const t = Buffer.alloc(13);
    t.writeUInt32BE(1, 0);
    t.write("tRNS", 4, "ascii");
    chunks.push(t);
  }
  const idat = Buffer.alloc(12);
  idat.write("IDAT", 4, "ascii");
  chunks.push(idat);
  return Buffer.concat(chunks);
}

function jpeg(width, height) {
  const soi = Buffer.from([0xff, 0xd8]);
  // An APP1 (Exif) segment before the frame header, as cameras write it.
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x10]), Buffer.alloc(14, 0x41)]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([soi, app1, sof, Buffer.alloc(64)]);
}

function gif(width, height) {
  const b = Buffer.alloc(13);
  b.write("GIF89a", 0, "ascii");
  b.writeUInt16LE(width, 6);
  b.writeUInt16LE(height, 8);
  return b;
}

function webpVP8X(width, height, { alpha = false } = {}) {
  const b = Buffer.alloc(30);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(22, 4);
  b.write("WEBP", 8, "ascii");
  b.write("VP8X", 12, "ascii");
  b.writeUInt32LE(10, 16);
  b[20] = alpha ? 0x10 : 0;
  b.writeUIntLE(width - 1, 24, 3);
  b.writeUIntLE(height - 1, 27, 3);
  return b;
}

// ── reading the size from the file header ──────────────────────────────────

test("image size: PNG, JPEG (Exif first), GIF and WebP headers", () => {
  assert.deepEqual(imageSize(png(1200, 630)), { format: "png", width: 1200, height: 630, alpha: false });
  assert.deepEqual(imageSize(png(800, 800, { colorType: 6 })), { format: "png", width: 800, height: 800, alpha: true });
  assert.equal(imageSize(png(900, 600, { colorType: 3, tRNS: true })).alpha, true);
  assert.deepEqual(imageSize(jpeg(1920, 1080)), { format: "jpeg", width: 1920, height: 1080, alpha: false });
  assert.deepEqual(imageSize(gif(640, 480)), { format: "gif", width: 640, height: 480, alpha: false });
  assert.deepEqual(imageSize(webpVP8X(1600, 900)), { format: "webp", width: 1600, height: 900, alpha: false });
  assert.equal(imageSize(Buffer.from("<html>not an image</html>")), null);
  assert.equal(imageSize(Buffer.alloc(0)), null);
});

// ── a page's promo image candidates ─────────────────────────────────────────

const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

test("image candidates: og:image, then twitter:image, then the JSON-LD Event image", () => {
  const html = `<head><meta property="og:image" content="/og.jpg"><meta property="og:image:alt" content="Delegates in the hall">
    <meta name="twitter:image" content="https://cdn.ev.org/tw.jpg"></head>
    ${ld({ "@type": "Event", name: "X", image: ["https://cdn.ev.org/ld.jpg"] })}${ld({ "@type": "Organization", logo: "https://ev.org/logo.png" })}`;
  assert.deepEqual(pickImageUrls(html, "https://ev.org/2027/"), [
    { url: "https://ev.org/og.jpg", alt: "Delegates in the hall", from: "og:image" },
    { url: "https://cdn.ev.org/tw.jpg", alt: null, from: "twitter:image" },
    { url: "https://cdn.ev.org/ld.jpg", alt: null, from: "JSON-LD Event.image" },
  ]);
});

// ── quality checks ──────────────────────────────────────────────────────────

const good = { status: 200, contentType: "image/jpeg", format: "jpeg", width: 1200, height: 630, alpha: false };

test("quality: a big photo passes; logos, icons, small, square-small, SVG, transparent PNG and non-images are refused", () => {
  assert.equal(judgeImage({ url: "https://ev.org/uploads/hall.jpg" }, good), null);
  assert.match(judgeImage({ url: "https://ev.org/uploads/site-logo.jpg" }, good), /logo/);
  assert.match(judgeImage({ url: "https://ev.org/icons/apple-touch-icon.png" }, good), /logo|icon/);
  assert.match(judgeImage({ url: "https://ev.org/favicon.jpg" }, good), /logo|icon/);
  assert.match(judgeImage({ url: "https://ev.org/a.jpg", alt: "ACME Conference logo" }, good), /logo/);
  assert.match(judgeImage({ url: "https://ev.org/a.jpg" }, { ...good, width: 500, height: 300 }), /too small/);
  assert.match(judgeImage({ url: "https://ev.org/a.jpg" }, { ...good, width: 400, height: 400 }), /too small/);
  assert.match(judgeImage({ url: "https://ev.org/a.jpg" }, { ...good, width: 1200, height: 150 }), /too small|strip/);
  assert.match(judgeImage({ url: "https://ev.org/a.svg" }, { ...good, contentType: "image/svg+xml", format: null }), /SVG|vector/i);
  assert.match(judgeImage({ url: "https://ev.org/a.png" }, { ...good, contentType: "image/png", format: "png", alpha: true }), /transparent/);
  assert.match(judgeImage({ url: "https://ev.org/a.jpg" }, { ...good, contentType: "text/html", format: null }), /not an image/);
  assert.match(judgeImage({ url: "https://ev.org/a.jpg" }, { ...good, status: 403 }), /HTTP 403/);
  assert.match(judgeImage({ url: "http://ev.org/a.jpg" }, good), /https/);
});

test("never used: competitors' hosts are configured; social, search, stock and news sites are built in", () => {
  assert.match(neverReason("www.facebook.com"), /social/);
  assert.match(neverReason("scontent.fkgl1-1.fna.fbcdn.net"), /social/);
  assert.match(neverReason("www.google.com"), /search/);
  assert.match(neverReason("images.unsplash.com"), /stock/);
  assert.match(neverReason("www.newtimes.co.rw"), /news/);
  assert.equal(neverReason("africahealthexcon.com"), null);
});

test("image key: the same picture with another size query or host case is the same image", () => {
  assert.equal(imageKey("https://EV.org/a.jpg?w=1200#x"), imageKey("https://ev.org/a.jpg?w=600"));
  assert.notEqual(imageKey("https://ev.org/a.jpg"), imageKey("https://ev.org/b.jpg"));
});

// ── the finder against fake sites ───────────────────────────────────────────

const SOURCES = [
  { id: "rcb-events", name: "Rwanda Convention Bureau", url: "https://rcb.rw/events", feed: "https://rcb.rw/api/cms/events", enabled: true, imagesAllowed: true },
  { id: "ticqet", name: "Ticqet", url: "https://www.ticqet.rw/", enabled: false, imagesAllowed: true, competitor: true },
  { id: "no-photos", name: "No Photos Org", url: "https://nophotos.rw/events", enabled: true, imagesAllowed: false },
];

/** A fake polite fetcher: pages by URL, image headers by URL, robots-blocked URLs. */
function fakeFetcher({ pages = {}, images = {}, blocked = [] } = {}) {
  const got = [];
  return {
    got,
    async get(url) {
      got.push(url);
      if (blocked.includes(url)) return { status: 0, url, body: "", blocked: true };
      const p = pages[url];
      if (p == null) return { status: 404, url, body: "" };
      if (typeof p === "object") return { status: p.status, url: p.url ?? url, body: p.body ?? "" };
      return { status: 200, url, body: p };
    },
    async getImageInfo(url) {
      got.push(url);
      if (blocked.includes(url)) return { status: 0, url, blocked: true };
      const i = images[url];
      if (!i) return { status: 404, url, contentType: "text/html" };
      return { status: 200, url, contentType: "image/jpeg", format: "jpeg", alpha: false, ...i };
    },
  };
}

const event = (o = {}) => ({
  type: "event", title: "Africa Health ExCon 2027", date: "2027-06-15T00:00:00+02:00", sourceName: "Rwanda Convention Bureau", sourceId: "rcb-events",
  sourceUrl: "https://africahealthexcon.com/", aggregated: true, image: null, imageAllowed: true, reviewNotes: ["needs photo"], confidence: { title: "high" }, ...o,
});
const page = (img, extra = "") => `<html><head><meta property="og:site_name" content="Africa Health ExCon"><meta property="og:image" content="${img}">${extra}</head><body>Join us</body></html>`;

test("og:image picked from the event's own page, credited to the organiser's site with the page link", async () => {
  const f = fakeFetcher({ pages: { "https://africahealthexcon.com/": page("/media/hall-2026.jpg") }, images: { "https://africahealthexcon.com/media/hall-2026.jpg": { width: 1600, height: 900 } } });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const l = event();
  const r = await finder.findAll([l]);
  assert.equal(r.found, 1);
  assert.equal(l.image, "https://africahealthexcon.com/media/hall-2026.jpg");
  assert.equal(l.imageFrom, "photo-finder");
  assert.deepEqual(l.photoCredit, { author: "Africa Health ExCon", license: PHOTO_FINDER_LICENSE, licenseUrl: null, sourceUrl: "https://africahealthexcon.com/" });
  assert.equal(PHOTO_FINDER_LICENSE, "Official event image, shown with credit; removed if the owner asks");
  assert.ok(!l.reviewNotes.includes("needs photo"));
  assert.ok(l.reviewNotes.some((n) => /found automatically/.test(n)));
});

test("a logo og:image is refused and the twitter:image is used instead", async () => {
  const html = page("/wp-content/uploads/ahe-logo.png", `<meta name="twitter:image" content="https://africahealthexcon.com/media/stage.jpg">`);
  const f = fakeFetcher({
    pages: { "https://africahealthexcon.com/": html },
    images: { "https://africahealthexcon.com/wp-content/uploads/ahe-logo.png": { width: 1200, height: 630 }, "https://africahealthexcon.com/media/stage.jpg": { width: 1200, height: 800 } },
  });
  const l = event();
  await new PhotoFinder({ fetcher: f, sources: SOURCES }).findAll([l]);
  assert.equal(l.image, "https://africahealthexcon.com/media/stage.jpg");
  assert.ok(!f.got.includes("https://africahealthexcon.com/wp-content/uploads/ahe-logo.png"), "a logo by its name is refused without downloading it");
});

test("a small image is refused and the listing still needs a photo", async () => {
  const f = fakeFetcher({ pages: { "https://africahealthexcon.com/": page("/media/thumb.jpg") }, images: { "https://africahealthexcon.com/media/thumb.jpg": { width: 300, height: 200 } } });
  const l = event();
  const r = await new PhotoFinder({ fetcher: f, sources: SOURCES }).findAll([l]);
  assert.equal(r.found, 0);
  assert.equal(l.image, null);
  assert.match(r.results[0].reason, /too small/);
});

test("robots.txt disallow: the page is never fetched (real polite fetcher)", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === "https://blocked-event.org/robots.txt") return new Response("User-agent: *\nDisallow: /", { status: 200 });
    return new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  const fetcher = new Fetcher({ cacheDir: mkdtempSync(join(tmpdir(), "photo-")), fetchImpl, sleep: async () => {} });
  const l = event({ sourceUrl: "https://blocked-event.org/2027" });
  const r = await new PhotoFinder({ fetcher, sources: SOURCES }).findAll([l]);
  assert.equal(l.image, null);
  assert.deepEqual(calls, ["https://blocked-event.org/robots.txt"]);
  assert.match(r.results[0].reason, /robots/);
});

test("a 403 page is skipped", async () => {
  const f = fakeFetcher({ pages: { "https://africahealthexcon.com/": { status: 403 } } });
  const l = event();
  const r = await new PhotoFinder({ fetcher: f, sources: SOURCES }).findAll([l]);
  assert.equal(l.image, null);
  assert.match(r.results[0].reason, /HTTP 403/);
});

test("competitor, social, news and the source's own calendar are never fetched", async () => {
  const f = fakeFetcher();
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const ls = [
    event({ title: "A", sourceUrl: "https://www.ticqet.rw/events/a" }),
    event({ title: "B", sourceUrl: "https://rcb.rw/events" }),
    event({ title: "C", sourceUrl: "https://www.facebook.com/someevent" }),
    event({ title: "D", sourceUrl: "https://www.newtimes.co.rw/article/1/d" }),
    event({ title: "E", sourceUrl: "https://example.org/e", bookingUrl: "https://ticqet.rw/e" }),
  ];
  const r = await finder.findAll(ls);
  assert.equal(r.found, 0);
  assert.deepEqual(f.got, ["https://example.org/e"], "only the one allowed page");
  assert.match(r.results[0].reason, /competitor/);
  assert.match(r.results[1].reason, /source/);
  assert.match(r.results[2].reason, /social/);
  assert.match(r.results[3].reason, /news/);
});

test("an image on a social CDN or a competitor's host is refused even when an official page points to it", async () => {
  const f = fakeFetcher({ pages: { "https://africahealthexcon.com/": page("https://scontent.xx.fbcdn.net/v/abc.jpg") } });
  const l = event();
  const r = await new PhotoFinder({ fetcher: f, sources: SOURCES }).findAll([l]);
  assert.equal(l.image, null);
  assert.match(r.results[0].reason, /social/);
});

test("a page that redirects to a blocked site is refused", async () => {
  const f = fakeFetcher({ pages: { "https://short-event.org/": { status: 200, url: "https://www.instagram.com/ev/", body: page("/x.jpg") } } });
  const l = event({ sourceUrl: "https://short-event.org/" });
  const r = await new PhotoFinder({ fetcher: f, sources: SOURCES }).findAll([l]);
  assert.equal(l.image, null);
  assert.match(r.results[0].reason, /social/);
});

test("images_allowed=false: never that source's own site, but the event's own site is fine", async () => {
  const f = fakeFetcher({
    pages: { "https://nophotos.rw/events/x": page("/a.jpg"), "https://own-event.org/": page("/poster.jpg") },
    images: { "https://own-event.org/poster.jpg": { width: 1080, height: 1350 } },
  });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const a = event({ title: "A", sourceId: "no-photos", sourceName: "No Photos Org", aggregated: false, imageAllowed: false, sourceUrl: "https://nophotos.rw/events/x" });
  const b = event({ title: "B", sourceId: "no-photos", sourceName: "No Photos Org", aggregated: false, imageAllowed: false, sourceUrl: "https://nophotos.rw/events/x", bookingUrl: "https://own-event.org/" });
  await finder.findAll([a, b]);
  assert.equal(a.image, null);
  assert.equal(b.image, "https://own-event.org/poster.jpg");
  assert.ok(!f.got.includes("https://nophotos.rw/events/x"));
});

test("dedupe: an image another event already uses is refused, and one image found for two events goes to neither", async () => {
  const f = fakeFetcher({
    pages: { "https://one.org/": page("https://cdn.org/shared.jpg"), "https://two.org/": page("https://cdn.org/shared.jpg?w=1200"), "https://three.org/": page("https://cdn.org/taken.jpg") },
    images: { "https://cdn.org/shared.jpg": { width: 1200, height: 630 }, "https://cdn.org/shared.jpg?w=1200": { width: 1200, height: 630 }, "https://cdn.org/taken.jpg": { width: 1200, height: 630 } },
  });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const one = event({ title: "One", sourceUrl: "https://one.org/" });
  const two = event({ title: "Two", sourceUrl: "https://two.org/" });
  const three = event({ title: "Three", sourceUrl: "https://three.org/" });
  const taken = new Map([[imageKey("https://cdn.org/taken.jpg"), "Some other event"]]);
  const r = await finder.findAll([one, two, three], { taken });
  assert.equal(r.found, 0);
  assert.equal(one.image, null);
  assert.equal(two.image, null);
  assert.equal(three.image, null);
  assert.match(r.results[0].reason, /also found for/);
  assert.match(r.results[2].reason, /already used by/);
});

test("only events are looked for, and a listing that has an image is left alone", async () => {
  const f = fakeFetcher();
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const r = await finder.findAll([event({ type: "place", title: "P" }), event({ title: "Has", image: "https://x.org/a.jpg" })]);
  assert.equal(r.tried, 0);
  assert.deepEqual(f.got, []);
});

test("the real fetcher reads image headers: content type and size, robots respected", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), accept: opts.headers.Accept, ua: opts.headers["User-Agent"] });
    if (String(url).endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /private/", { status: 200 });
    if (String(url) === "https://img.org/big.png") return new Response(png(1400, 700), { status: 200, headers: { "content-type": "image/png" } });
    return new Response("x", { status: 404 });
  };
  const fetcher = new Fetcher({ cacheDir: mkdtempSync(join(tmpdir(), "photo-")), fetchImpl, sleep: async () => {} });
  const info = await fetcher.getImageInfo("https://img.org/big.png");
  assert.deepEqual({ ...info, fromCache: undefined }, { status: 200, url: "https://img.org/big.png", contentType: "image/png", format: "png", width: 1400, height: 700, alpha: false, fromCache: undefined });
  assert.equal((await fetcher.getImageInfo("https://img.org/big.png")).fromCache, true, "cached: not downloaded twice");
  assert.equal(calls.filter((c) => c.url === "https://img.org/big.png").length, 1);
  assert.ok(calls.every((c) => c.ua === "EpiphanyBot/0.1"));
  const blocked = await fetcher.getImageInfo("https://img.org/private/a.jpg");
  assert.equal(blocked.blocked, true);
  assert.ok(!calls.some((c) => c.url.includes("/private/")));
});

test("quality: a script-made thumbnail (admin-ajax.php, play overlay) is not an image file", () => {
  assert.match(judgeImage({ url: "https://www.iccaworld.org/wp-admin/admin-ajax.php?action=rank_math_overlay_thumb&id=870&type=play" }, good), /script/);
});

test("a tag or category archive page is not the event's own page, and an http image is called an image", async () => {
  const f = fakeFetcher({ pages: { "https://org.org/events/x/": page("http://cdn.org/a.jpg") } });
  const finder = new PhotoFinder({ fetcher: f, sources: SOURCES });
  const a = event({ title: "A", sourceUrl: "https://amref.org/tag/africa-health-agenda-international-conference/" });
  const b = event({ title: "B", sourceUrl: "https://org.org/category/events/" });
  const c = event({ title: "C", sourceUrl: "https://org.org/events/x/" });
  const r = await finder.findAll([a, b, c]);
  assert.match(r.results[0].reason, /archive/);
  assert.match(r.results[1].reason, /archive/);
  assert.match(r.results[2].reason, /image is not on an https address/);
  assert.deepEqual(f.got, ["https://org.org/events/x/"]);
});
