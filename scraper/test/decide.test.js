import { test } from "node:test";
import assert from "node:assert/strict";
import { decideStatus, dropReason } from "../src/decide.js";

const now = new Date("2026-12-10T12:00:00+02:00");
const good = {
  type: "event", category: "Sports", title: "Tour du Rwanda 2027",
  description: "Eight days of international road cycling across Rwanda, finishing in Kigali.",
  date: "2027-02-20T00:00:00+02:00", endsAt: "2027-02-28T23:59:00+02:00",
  location: { name: "Amahoro National Stadium, Kigali", lat: -1.955, lng: 30.118 }, price: 0,
  image: "https://tourdurwanda.rw/og.png", imageAllowed: true, photoCredit: { author: "Tour du Rwanda", sourceUrl: "https://tourdurwanda.rw/" },
  sourceUrl: "https://tourdurwanda.rw/the-race", source: "scraped", descriptionOwnWords: true,
  confidence: { title: "high", date: "high", location: "high" }, lastFixes: [], eventStatus: "scheduled",
};

const OK = { verdict: "ok", reasons: [], confidence: "high" };
const FLAG = { verdict: "flag", reasons: ["The price looks too good to be true."], confidence: "high" };
const at = (patch = {}, ctx = {}) => decideStatus({ ...good, ...patch }, { now, moderation: OK, ...ctx });

test("rules check passes and the AI moderator says ok: live", () => {
  assert.deepEqual(at(), { status: "live", reasons: [] });
});

test("the AI moderator flags it: pending_review with the moderator's reasons", () => {
  const d = at({}, { moderation: FLAG });
  assert.equal(d.status, "pending_review");
  assert.deepEqual(d.reasons, ["AI moderator: The price looks too good to be true."]);
});

test("the moderator said ok but was unsure, or never checked it: pending_review", () => {
  assert.equal(at({}, { moderation: { ...OK, confidence: "low" } }).status, "pending_review");
  const d = at({}, { moderation: null });
  assert.equal(d.status, "pending_review");
  assert.match(d.reasons[0], /Not checked/);
});

test("a fixable app-check failure goes to review even when the moderator says ok", () => {
  const d = at({ lastFixes: ["Add the date and start time."] });
  assert.equal(d.status, "pending_review");
  assert.deepEqual(d.reasons, ["App check: Add the date and start time."]);
  assert.equal(at({ descriptionOwnWords: false }).status, "pending_review");
});

test("auto_live off: what would go live goes to pending_review", () => {
  const d = at({}, { autoLive: false });
  assert.equal(d.status, "pending_review");
  assert.match(d.reasons[0], /Auto-live is off/);
  assert.equal(at({}, { autoLive: false, moderation: FLAG }).reasons[0], "AI moderator: The price looks too good to be true.");
});

const drops = [
  ["past event", { date: "2026-11-01T10:00:00+02:00", endsAt: null }, /past/i],
  ["cancelled", { eventStatus: "cancelled" }, /cancelled/i],
  ["postponed", { eventStatus: "postponed" }, /postponed/i],
  ["title not high confidence", { confidence: { ...good.confidence, title: "medium" } }, /title/i],
  ["date not high confidence", { confidence: { ...good.confidence, date: "low" } }, /date/i],
  ["place not high confidence", { confidence: { ...good.confidence, location: "low" } }, /place/i],
];
for (const [name, patch, re] of drops) {
  test(`dropped (not queued) when: ${name}`, () => {
    const d = at(patch, { moderation: FLAG });
    assert.equal(d.status, "drop");
    assert.equal(d.reasons.length, 1);
    assert.match(d.reasons[0], re);
    assert.equal(dropReason({ ...good, ...patch }, { now }), d.reasons[0]);
  });
}

test("dropped when it duplicates an existing listing (same title, day and place)", () => {
  const existing = [{ id: "e-1", title: "TOUR DU RWANDA 2027", starts_at: "2027-02-19T22:00:00+00:00", address: "Amahoro National Stadium", source_url: "https://other.rw/x" }];
  const d = at({}, { existing });
  assert.equal(d.status, "drop");
  assert.match(d.reasons[0], /Duplicate of listing e-1/);
});

test("no image on the page: needs_photo (not review), keeping any moderator flags as notes", () => {
  const d = at({ image: null });
  assert.equal(d.status, "needs_photo");
  assert.match(d.reasons[0], /no image/);
  const flagged = at({ image: null }, { moderation: FLAG });
  assert.equal(flagged.status, "needs_photo");
  assert.ok(flagged.reasons.includes("AI moderator: The price looks too good to be true."));
  assert.match(at({ image: null, imageAllowed: false }).reasons[0], /switched off/);
});

test("a place needs only title and place confidence, not a date", () => {
  const place = { ...good, type: "place", date: undefined, endsAt: undefined, confidence: { title: "high", location: "high" } };
  assert.equal(decideStatus(place, { now, moderation: OK }).status, "live");
});

test("past-event rule uses ends_at: a running multi-day event is not past, an ended one is dropped", () => {
  assert.equal(at({ date: "2026-12-05T08:00:00+02:00", endsAt: "2026-12-12T00:00:00+02:00" }).status, "live");
  assert.equal(at({ date: "2026-12-05T08:00:00+02:00", endsAt: "2026-12-10T00:00:00+02:00" }).status, "live", "an end with no time runs to the end of that day");
  const ended = at({ date: "2026-12-01T08:00:00+02:00", endsAt: "2026-12-09T00:00:00+02:00" });
  assert.equal(ended.status, "drop");
  assert.match(ended.reasons[0], /past/i);
});

test("items: no place is fine (shops deliver nationwide), but title and price must be sure", () => {
  const item = { ...good, type: "item", category: "Crafts", date: undefined, endsAt: undefined, price: 15000, location: null, confidence: { title: "high", price: "high", location: "low" } };
  assert.notEqual(decideStatus(item, { now, moderation: OK }).status, "drop");
  const unsurePrice = decideStatus({ ...item, confidence: { title: "high", price: "medium" } }, { now, moderation: OK });
  assert.equal(unsurePrice.status, "drop");
  assert.match(unsurePrice.reasons[0], /price/);
  assert.match(decideStatus({ ...item, confidence: { title: "low", price: "high" } }, { now, moderation: OK }).reasons[0], /title/);
});
