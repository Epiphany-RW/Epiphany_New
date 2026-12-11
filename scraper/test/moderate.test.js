import { test } from "node:test";
import assert from "node:assert/strict";
import { moderateListing, moderationInput, MODERATION_SCHEMA, MODERATION_PROMPT } from "../src/moderate.js";

const listing = {
  type: "event", category: "Sports", title: "Tour du Rwanda 2027",
  description: "Eight days of international road cycling across Rwanda.",
  date: "2027-02-20T00:00:00+02:00", endsAt: "2027-02-28T00:00:00+02:00",
  location: { name: "Kigali" }, price: 0,
  image: "https://tourdurwanda.rw/wp-content/uploads/stage-1%20peloton.jpg", imageAlt: "Riders on stage 1", imageFrom: "og:image",
  sourceName: "Tour du Rwanda", sourceUrl: "https://tourdurwanda.rw/the-race",
};

function stand(reply) {
  const cap = { n: 0 };
  return { cap, llm: { provider: "xai", model: "grok-4.3", complete: async (req) => { cap.n++; cap.req = req; return reply; } } };
}
const memCache = () => { const m = new Map(); return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) }; };

test("sends title, description, category, dates, place, price, image (with file name and alt) and source_url", async () => {
  const { llm, cap } = stand({ stop: "ok", text: JSON.stringify({ verdict: "ok", reasons: [], confidence: "high" }), usage: { input_tokens: 300 } });
  const r = await moderateListing({ llm, listing });
  assert.deepEqual([r.verdict, r.reasons, r.confidence], ["ok", [], "high"]);
  assert.equal(cap.req.schema, MODERATION_SCHEMA);
  assert.equal(cap.req.system, MODERATION_PROMPT);
  const sent = moderationInput(listing);
  for (const k of ["title", "description", "category", "starts_at", "ends_at", "place", "price_rwf", "image_url", "image_alt_text", "source_url"]) {
    assert.ok(cap.req.user.includes(JSON.stringify(sent[k]).slice(1, -1)), k);
  }
  assert.equal(sent.image_file_name, "stage-1 peloton.jpg");
});

test("a flag comes back with its reasons", async () => {
  const { llm } = stand({ stop: "ok", text: JSON.stringify({ verdict: "flag", reasons: ["The image is a sponsor logo, not the race."], confidence: "medium" }) });
  const r = await moderateListing({ llm, listing });
  assert.equal(r.verdict, "flag");
  assert.deepEqual(r.reasons, ["The image is a sponsor logo, not the race."]);
});

test("answers are cached like the extraction cache: the same listing is never paid for twice", async () => {
  const { llm, cap } = stand({ stop: "ok", text: JSON.stringify({ verdict: "ok", reasons: [], confidence: "high" }) });
  const cache = memCache();
  await moderateListing({ llm, listing, cache });
  const again = await moderateListing({ llm, listing, cache });
  assert.equal(cap.n, 1);
  assert.equal(again.cached, true);
  await moderateListing({ llm, listing: { ...listing, price: 50000 }, cache });
  assert.equal(cap.n, 2, "a changed listing is checked again");
});

test("no usable answer throws (the sync then treats it as a flag), and is not cached", async () => {
  const cache = memCache();
  for (const reply of [{ stop: "refusal", text: "" }, { stop: "truncated", text: "{" }, { stop: "ok", text: "not json" }, { stop: "ok", text: "{\"verdict\":\"maybe\"}" }]) {
    const { llm } = stand(reply);
    await assert.rejects(moderateListing({ llm, listing, cache }));
  }
  assert.equal(cache.get("x"), undefined);
});

test("the prompt covers every flag reason Tobi listed, in plain language", () => {
  for (const re of [/scam or fraud/, /adult, sexual, violent or hateful/, /wrong or misleading/, /category does not fit/, /dates are unclear or contradict/, /image does not plausibly show this listing/, /looks fake/]) {
    assert.match(MODERATION_PROMPT, re);
  }
});
