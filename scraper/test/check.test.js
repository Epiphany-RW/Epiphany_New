import { test } from "node:test";
import assert from "node:assert/strict";
import { checkListing } from "../src/check.js";

const good = {
  type: "event", category: "Music", title: "Kigali Jazz Night",
  description: "An evening of live jazz in Kigali with three local bands and food stalls.",
  image: "https://ex.rw/j.jpg", location: { name: "Kigali", lat: -1.95, lng: 30.1 },
  date: "2099-01-20T18:00:00+02:00", price: 0, source: "scraped",
};

test("a complete upcoming event passes", () => {
  assert.equal(checkListing(good).pass, true);
});

test("same rules as the web app: past dates, missing photo, ALL CAPS", () => {
  const r = checkListing({ ...good, date: "2001-01-01T00:00:00+02:00", image: null, title: "KIGALI JAZZ NIGHT" });
  const texts = r.fixes.map((f) => f.text).join("\n");
  assert.match(texts, /in the past/);
  assert.match(texts, /real photo/);
  assert.match(texts, /ALL CAPS/);
});

test("scraped listings may carry links in the description", () => {
  assert.equal(checkListing({ ...good, description: good.description + " See https://ex.rw" }).pass, true);
});

// ends_at rules (web/src/lib/check.ts): past by the end, at most 60 days long.
const day = 864e5;
const kigaliMidnight = (ms) => new Date(ms + 2 * 3600e3).toISOString().slice(0, 10) + "T00:00:00+02:00";

test("a multi-day event that started but has not ended still passes", () => {
  const r = checkListing({ ...good, date: new Date(Date.now() - 3 * day).toISOString(), endsAt: kigaliMidnight(Date.now() + 5 * day) });
  assert.equal(r.pass, true, JSON.stringify(r.fixes));
});

test("an event whose end has passed has ended", () => {
  const r = checkListing({ ...good, date: new Date(Date.now() - 10 * day).toISOString(), endsAt: kigaliMidnight(Date.now() - 3 * day) });
  assert.match(r.fixes.map((f) => f.text).join("\n"), /already ended/);
});

test("an end with no time counts the whole of that day", () => {
  // Ends "today" (00:00 Kigali): still running until midnight tonight.
  const r = checkListing({ ...good, date: new Date(Date.now() - 2 * day).toISOString(), endsAt: kigaliMidnight(Date.now()) });
  assert.doesNotMatch(r.fixes.map((f) => f.text).join("\n"), /already ended/);
});

test("the end must be after the start, and an event runs at most 60 days", () => {
  const before = checkListing({ ...good, endsAt: "2099-01-19T18:00:00+02:00" });
  assert.match(before.fixes.map((f) => f.text).join("\n"), /end must be after the start/);
  const long = checkListing({ ...good, endsAt: "2099-03-22T18:00:00+02:00" });
  assert.match(long.fixes.map((f) => f.text).join("\n"), /up to 60 days/);
  const sixty = checkListing({ ...good, endsAt: "2099-03-21T18:00:00+02:00" });
  assert.equal(sixty.pass, true);
});
