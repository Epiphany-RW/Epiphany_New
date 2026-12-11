import { test } from "node:test";
import assert from "node:assert/strict";
import { fromJsonLd } from "../src/jsonld.js";

const ctx = { pageUrl: "https://ex.rw/e/1", sourceName: "Example RW" };

test("maps a schema.org Event with an RWF offer", () => {
  const l = fromJsonLd({
    "@type": "MusicEvent", name: "Kigali Jazz Night", description: "An evening of live jazz in Kigali with local bands. Doors open at six.",
    startDate: "2027-01-20T18:00", endDate: "2027-01-20T23:00",
    location: { "@type": "Place", name: "Kigali Cultural Village", address: { streetAddress: "KG 7 Ave", addressLocality: "Kigali" }, geo: { latitude: "-1.95", longitude: "30.1" } },
    offers: { price: "10000", priceCurrency: "RWF" }, image: ["https://ex.rw/j.jpg"], url: "https://ex.rw/e/1",
  }, ctx);
  assert.equal(l.type, "event");
  assert.equal(l.category, "Music");
  assert.equal(l.title, "Kigali Jazz Night");
  assert.equal(l.date, "2027-01-20T18:00:00+02:00");
  assert.equal(l.price, 10000);
  assert.equal(l.location.name, "Kigali Cultural Village, KG 7 Ave, Kigali");
  assert.equal(l.location.lat, -1.95);
  assert.equal(l.image, "https://ex.rw/j.jpg");
  assert.equal(l.sourceUrl, "https://ex.rw/e/1");
  assert.equal(l.confidence.date, "high");
});

test("does not convert foreign prices: keeps null and leaves a review note", () => {
  const l = fromJsonLd({ "@type": "Product", name: "Woven bowl set", offers: [{ "@type": "Offer", price: "25.00", priceCurrency: "USD" }] }, ctx);
  assert.equal(l.type, "item");
  assert.equal(l.price, null);
  assert.ok(l.reviewNotes.some((n) => n.includes("USD 25.00")));
});

test("free events get price 0", () => {
  const l = fromJsonLd({ "@type": "Event", name: "Car Free Day", startDate: "2027-02-01", isAccessibleForFree: true }, ctx);
  assert.equal(l.price, 0);
  assert.equal(l.date, "2027-02-01T00:00:00+02:00");
  assert.ok(l.reviewNotes.some((n) => /time/i.test(n)));
});

test("long source descriptions are cut to a short excerpt and flagged for rewriting", () => {
  const long = "First sentence here about the thing. ".repeat(30);
  const l = fromJsonLd({ "@type": "Product", name: "Coffee", description: long }, ctx);
  assert.ok(l.description.length <= 240);
  assert.ok(l.reviewNotes.some((n) => /own words/i.test(n)));
});

test("ignores types we do not list", () => {
  assert.equal(fromJsonLd({ "@type": "Organization", name: "X" }, ctx), null);
  assert.equal(fromJsonLd({ "@type": "BreadcrumbList" }, ctx), null);
});

test("picks categories from type and keywords", () => {
  assert.equal(fromJsonLd({ "@type": "SportsEvent", name: "Tour du Rwanda" }, ctx).category, "Sports");
  assert.equal(fromJsonLd({ "@type": "Product", name: "Light roast coffee beans" }, ctx).category, "Food & coffee");
  assert.equal(fromJsonLd({ "@type": "Museum", name: "Ethnographic Museum" }, ctx).category, "Museums & galleries");
});

test("a ProductGroup takes its image and price from the first variant", () => {
  const l = fromJsonLd({
    "@type": "ProductGroup", name: "Flourish Woven Bowls",
    hasVariant: [{ "@type": "Product", image: "https://cdn.ex/b.jpg", offers: { price: "40.00", priceCurrency: "USD", availability: "https://schema.org/InStock" } }],
  }, ctx);
  assert.equal(l.image, "https://cdn.ex/b.jpg");
  assert.ok(l.reviewNotes.some((n) => n.includes("USD 40.00")));
});

test("says when the source shows the product as out of stock", () => {
  const l = fromJsonLd({ "@type": "Product", name: "Gift box", offers: [{ price: "44.99", priceCurrency: "USD", availability: "https://schema.org/OutOfStock" }] }, ctx);
  assert.ok(l.reviewNotes.some((n) => /out of stock/i.test(n)));
});

test("keywords match whole words only: 'Teal' is not tea", () => {
  assert.notEqual(fromJsonLd({ "@type": "Product", name: "Woven ornament, Teal Sea & Sky" }, ctx).category, "Food & coffee");
  assert.equal(fromJsonLd({ "@type": "Product", name: "Hand carved safari magnet set" }, ctx).category, "Crafts & art");
});

test("reads eventStatus, marks the description as source text, and rates a stated venue as high confidence", () => {
  const l = fromJsonLd({ "@type": "Event", name: "Kigali Book Fair", startDate: "2027-03-01", eventStatus: "https://schema.org/EventCancelled", location: { name: "Kigali Public Library" }, description: "A fair." }, ctx);
  assert.equal(l.eventStatus, "cancelled");
  assert.equal(l.descriptionOwnWords, false);
  assert.equal(l.confidence.location, "high");
  assert.equal(l.confidence.date, "high");
});

test("a multi-day event's endDate becomes endsAt (date-only end kept as 00:00 Kigali)", () => {
  const l = fromJsonLd({ "@type": "SportsEvent", name: "Tour du Rwanda 2027", startDate: "2027-02-20", endDate: "2027-02-28", location: { "@type": "Place", name: "Kigali" } }, ctx);
  assert.equal(l.date, "2027-02-20T00:00:00+02:00");
  assert.equal(l.endsAt, "2027-02-28T00:00:00+02:00");
  const oneDay = fromJsonLd({ "@type": "Event", name: "Kigali Jazz Night", startDate: "2027-01-20T18:00", endDate: "2027-01-20", location: { "@type": "Place", name: "Kigali" } }, ctx);
  assert.equal(oneDay.endsAt, null);
});
