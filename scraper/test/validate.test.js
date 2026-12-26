import { test } from "node:test";
import assert from "node:assert/strict";
import { isPastEvent, dedupeKey, dedupe } from "../src/validate.js";

const now = new Date("2026-12-10T12:00:00+02:00");

test("events that already ended are past; multi-day events still running are not", () => {
  assert.equal(isPastEvent({ type: "event", date: "2026-12-01T10:00:00+02:00" }, now), true);
  assert.equal(isPastEvent({ type: "event", date: "2026-12-01T10:00:00+02:00", endsAt: "2026-12-20T18:00:00+02:00" }, now), false);
  assert.equal(isPastEvent({ type: "event", date: "2027-02-20T00:00:00+02:00" }, now), false);
  assert.equal(isPastEvent({ type: "item" }, now), false);
});

test("an event on today's date with no time is not dropped", () => {
  assert.equal(isPastEvent({ type: "event", date: "2026-12-10T00:00:00+02:00", dateOnly: true }, now), false);
});

test("dedupe key ignores case, punctuation and time of day", () => {
  const a = { title: "Tour du Rwanda 2027!", date: "2027-02-20T09:00:00+02:00", location: { name: "Kigali" } };
  const b = { title: "tour du rwanda 2027", date: "2027-02-20T00:00:00+02:00", location: { name: "KIGALI" } };
  assert.equal(dedupeKey(a), dedupeKey(b));
});

test("dedupe keeps the most complete copy", () => {
  const a = { title: "X event", date: "2027-01-01", location: { name: "K" }, image: null };
  const b = { title: "X event", date: "2027-01-01", location: { name: "K" }, image: "https://i" };
  const out = dedupe([a, b]);
  assert.equal(out.length, 1);
  assert.equal(out[0].image, "https://i");
});

test("toEndIso keeps a date-only end as 00:00 Kigali and drops a same-day one", async () => {
  const { toEndIso } = await import("../src/dates.js");
  assert.equal(toEndIso("2027-02-28", "2027-02-20T00:00:00+02:00"), "2027-02-28T00:00:00+02:00");
  assert.equal(toEndIso("2027-02-20", "2027-02-20T18:00:00+02:00"), null);
  assert.equal(toEndIso("2027-02-20T23:00", "2027-02-20T18:00:00+02:00"), "2027-02-20T23:00:00+02:00");
});

test("a month-only event counts as past only after that month ends", () => {
  const l = { type: "event", date: "2027-04-01T00:00:00+02:00", dateOnly: true, dateMonthOnly: "2027-04" };
  assert.equal(isPastEvent(l, new Date("2027-04-30T20:00:00+02:00")), false);
  assert.equal(isPastEvent(l, new Date("2027-05-01T00:30:00+02:00")), true);
});
