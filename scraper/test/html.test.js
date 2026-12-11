import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJsonLd, htmlToText, extractLinks, extractMeta, extractImages } from "../src/html.js";

const PAGE = `<!doctype html><html><head><title>Hi &amp; bye</title>
<meta property="og:image" content="https://ex.rw/img/a.jpg">
<meta property="og:site_name" content="Example RW">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"X"},{"@type":"MusicEvent","name":"Jazz"}]}</script>
<script type="application/ld+json">[{"@type":"Product","name":"Basket"}]</script>
<script type="application/ld+json">{ broken json </script>
<style>.a{}</style></head><body><nav>Menu</nav><h1>Hello</h1><p>World&nbsp;&#8211; ok</p>
<a href="/product/one/">One</a><a href="https://other.com/x">Other</a><a href="#top">Top</a>
<img src="/img/b.png"><img data-src="https://ex.rw/img/c.webp"></body></html>`;

test("extracts JSON-LD objects, flattening @graph and arrays, skipping broken blocks", () => {
  const types = extractJsonLd(PAGE).map((o) => o["@type"]);
  assert.deepEqual(types, ["Organization", "MusicEvent", "Product"]);
});

test("turns HTML into readable text without scripts or styles", () => {
  const t = htmlToText(PAGE);
  assert.match(t, /Hello/);
  assert.match(t, /World – ok/);
  assert.doesNotMatch(t, /schema\.org|\.a\{\}/);
});

test("resolves links against the page URL and drops fragments", () => {
  const links = extractLinks(PAGE, "https://ex.rw/shop/");
  assert.ok(links.includes("https://ex.rw/product/one/"));
  assert.ok(links.includes("https://other.com/x"));
  assert.ok(!links.some((l) => l.includes("#")));
});

test("reads og meta and title", () => {
  const m = extractMeta(PAGE);
  assert.equal(m.ogImage, "https://ex.rw/img/a.jpg");
  assert.equal(m.siteName, "Example RW");
  assert.equal(m.title, "Hi & bye");
});

test("lists image URLs found on the page, absolute", () => {
  const imgs = extractImages(PAGE, "https://ex.rw/shop/");
  assert.deepEqual(imgs, ["https://ex.rw/img/a.jpg", "https://ex.rw/img/b.png", "https://ex.rw/img/c.webp"]);
});
