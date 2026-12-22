import { test } from "node:test";
import assert from "node:assert/strict";
import { toRow, buildReport, bookingUrlOf } from "../src/output.js";

const l = {
  type: "event", category: "Sports", title: "Tour du Rwanda 2027", description: "Eight days of racing.",
  image: "https://i", imageAllowed: true, location: { name: "Kigali", lat: -1.95, lng: 30.1 }, price: null, date: "2027-02-20T00:00:00+02:00",
  sourceName: "Tour du Rwanda", sourceUrl: "https://tourdurwanda.rw/", photoCredit: { author: "Tour du Rwanda", sourceUrl: "https://tourdurwanda.rw/" },
  lastFixes: ["Say whether the event is free or enter the ticket price in RWF."], reviewNotes: [],
};

test("rows default to pending_review, marked scraped, with the check fixes as reasons", () => {
  const r = toRow(l);
  assert.equal(r.status, "pending_review");
  assert.equal(r.source, "scraped");
  assert.equal(r.source_url, "https://tourdurwanda.rw/");
  assert.equal(r.starts_at, "2027-02-20T00:00:00+02:00");
  assert.equal(r.address, "Kigali");
  assert.deepEqual(r.check_result, { pass: false, fixes: l.lastFixes, flags: l.lastFixes }, "flags: what the admin Review page shows");
});

test("the source image is written with its credit; no image means no credit", () => {
  const r = toRow(l);
  assert.equal(r.image, "https://i");
  assert.deepEqual(r.photo_credit, l.photoCredit);
  const none = toRow({ ...l, image: null });
  assert.equal(none.image, null);
  assert.equal(none.photo_credit, null);
});

test("the file report wraps listings in {listings} so the admin import reads it", () => {
  const rep = buildReport([l], { mode: "dry-run" });
  assert.ok(Array.isArray(rep.listings));
  assert.equal(rep.listings[0].source, "scraped");
});

test("rows match the migrations: no id (DB default), text cut to the column limits", () => {
  const r = toRow({ ...l, title: "T".repeat(150), location: { name: "A".repeat(250), lat: null, lng: null }, hours: "H".repeat(250) });
  assert.equal("id" in r, false);
  assert.equal(r.title.length, 120);
  assert.equal(r.address.length, 200);
  assert.equal(r.hours.length, 200);
  assert.deepEqual(Object.keys(r).sort(), [
    "address", "category", "check_result", "delivery", "description", "ends_at", "hours", "image", "image_small", "image_candidate", "lat", "lng",
    "photo_credit", "pickup", "price", "price_range", "source", "source_name", "source_url", "starts_at", "status", "stock", "title", "type", "capacity",
  ].sort());
});

test("an official booking link is written only when it is a valid https link (0008)", () => {
  assert.equal("booking_url" in toRow(l), false);
  const r = toRow({ ...l, bookingUrl: " https://visitrwanda.com/book ", bookingNote: "Permits must be booked in advance" });
  assert.equal(r.booking_url, "https://visitrwanda.com/book");
  assert.equal(r.booking_note, "Permits must be booked in advance");
  assert.equal("booking_url" in toRow({ ...l, bookingUrl: "http://visitrwanda.com/book" }), false);
  assert.equal(bookingUrlOf("javascript:alert(1)"), null);
  assert.equal(bookingUrlOf("https://localhost"), null);
  assert.equal(bookingUrlOf(`https://x.rw/${"a".repeat(500)}`), null);
});

test("links the database only accepts as https (0015): others are left out", () => {
  const l = { type: "event", title: "T", image: "https://a.rw/i.jpg", sourceUrl: "https://a.rw/p",
    photoCredit: { author: "A", license: "CC", licenseUrl: "http://creativecommons.org/licenses/by/4.0/", sourceUrl: "http://a.rw/p" },
    imageCandidate: { url: "http://a.rw/c.jpg", owner: "A" } };
  const r = toRow(l);
  assert.equal(r.photo_credit.licenseUrl, null);
  assert.equal(r.photo_credit.sourceUrl, null);
  assert.equal(r.photo_credit.author, "A");
  assert.equal(r.image_candidate, null);
  const ok = toRow({ ...l, photoCredit: { author: "A", license: "CC", licenseUrl: "https://creativecommons.org/x", sourceUrl: "https://a.rw/p" }, imageCandidate: { url: "https://a.rw/c.jpg", owner: "A" } });
  assert.equal(ok.photo_credit.licenseUrl, "https://creativecommons.org/x");
  assert.equal(ok.image_candidate.url, "https://a.rw/c.jpg");
});
