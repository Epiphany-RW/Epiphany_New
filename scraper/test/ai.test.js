import { test } from "node:test";
import assert from "node:assert/strict";
import { extractListings, LISTING_SCHEMA, SYSTEM_PROMPT } from "../src/ai.js";

const page = {
  url: "https://tourdurwanda.rw/", sourceName: "Tour du Rwanda", today: "2026-12-10",
  text: "Tour du Rwanda 2027. 20 - 28 Feb 2027. Africa's premier cycling race. Amahoro National Stadium, Kigali.",
  images: ["https://tourdurwanda.rw/og.png"],
};
const item = {
  type: "event", category: "Sports", title: "Tour du Rwanda 2027",
  description: "Eight days of international road cycling across Rwanda.",
  start_date: "2027-02-20", start_time: null, end_date: "2027-02-28", event_status: "scheduled",
  address: "Amahoro National Stadium, Kigali", lat: null, lng: null, price_rwf: null, price_text: null,
  image_url: "https://tourdurwanda.rw/og.png", hours: null, price_range: null,
  confidence: { title: "high", category: "high", description: "high", date: "high", address: "high", price: "low", image: "medium" },
};
function stand(reply, cap = {}) {
  return { provider: "test", model: "m-1", complete: async (req) => { cap.req = req; cap.n = (cap.n || 0) + 1; return reply; } };
}
const ok = (listings) => ({ text: JSON.stringify({ listings }), stop: "ok", usage: { input_tokens: 1200, output_tokens: 300 } });

test("sends the system prompt, the page and the strict schema to whichever provider", async () => {
  const cap = {};
  await extractListings({ llm: stand(ok([item]), cap), page });
  assert.equal(cap.req.system, SYSTEM_PROMPT);
  assert.deepEqual(cap.req.schema, LISTING_SCHEMA);
  assert.match(cap.req.user, /PAGE URL: https:\/\/tourdurwanda\.rw\//);
  assert.match(cap.req.user, /<page>[\s\S]*Amahoro/);
});

test("maps the reply to listings and always sets source_url to the page", async () => {
  const { listings, usage } = await extractListings({ llm: stand(ok([item])), page });
  const l = listings[0];
  assert.equal(l.sourceUrl, page.url);
  assert.equal(l.date, "2027-02-20T00:00:00+02:00");
  assert.equal(l.endsAt, "2027-02-28T00:00:00+02:00");
  assert.equal(l.location.name, "Amahoro National Stadium, Kigali");
  assert.equal(l.confidence.location, "high");
  assert.equal(l.eventStatus, "scheduled");
  assert.equal(l.descriptionOwnWords, true);
  assert.equal(usage.input_tokens, 1200);
});

test("drops an image URL that is not on the page (no invented images)", async () => {
  const { listings } = await extractListings({ llm: stand(ok([{ ...item, image_url: "https://stock.example/x.jpg" }])), page });
  assert.equal(listings[0].image, null);
});

test("drops a category that does not belong to the listing type", async () => {
  const { listings } = await extractListings({ llm: stand(ok([{ ...item, category: "Fashion" }])), page });
  assert.equal(listings[0].category, "");
});

test("a refusal returns no listings and a warning instead of throwing", async () => {
  const r = await extractListings({ llm: stand({ text: "", stop: "refusal", usage: {} }), page });
  assert.equal(r.listings.length, 0);
  assert.match(r.warning, /refus/i);
});

test("invalid JSON returns a warning, not a crash", async () => {
  const r = await extractListings({ llm: stand({ text: "{oops", stop: "truncated", usage: {} }), page });
  assert.equal(r.listings.length, 0);
  assert.match(r.warning, /JSON/);
});

test("the same page is not paid for twice: results are cached per provider, model and content", async () => {
  const store = new Map();
  const cache = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
  const cap = {};
  const llm = stand(ok([item]), cap);
  await extractListings({ llm, page, cache });
  const again = await extractListings({ llm, page, cache });
  assert.equal(cap.n, 1);
  assert.equal(again.cached, true);
  assert.equal(again.listings[0].title, "Tour du Rwanda 2027");
  await extractListings({ llm, page: { ...page, text: page.text + " Changed." }, cache });
  assert.equal(cap.n, 2);
});

test("the schema is strict: every object closes additionalProperties and requires every key", () => {
  const walk = (s) => {
    if (s && s.type === "object") {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s && s.items) walk(s.items);
  };
  walk(LISTING_SCHEMA);
});
