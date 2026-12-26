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
  ["no title", { title: "  " }, /no title/i],
  ["title is a placeholder", { title: "Unknown" }, /no title/i],
  ["title confidence not stated", { confidence: { date: "high", location: "high" } }, /no title/i],
  ["event with no date at all", { date: null, endsAt: null, confidence: { ...good.confidence, date: "low" } }, /no date/i],
  ["event with an unreadable date", { date: "sometime", endsAt: null }, /no date/i],
  ["unsure date whose best guess is past", { date: "2025-11-01T00:00:00+02:00", endsAt: null, dateOnly: true, confidence: { ...good.confidence, date: "low" } }, /past/i],
  ["cancelled even when unsure of the place", { eventStatus: "cancelled", confidence: { ...good.confidence, location: "low" } }, /cancelled/i],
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

// Unsure, not wrong: these reach the admin Review queue with a reason the admin can act on (Tobi, 14 Dec 2026).
test("unsure title: pending_review, reason names the level and the AI's guess", () => {
  const d = at({ confidence: { ...good.confidence, title: "medium" } });
  assert.equal(d.status, "pending_review");
  assert.equal(d.reasons[0], 'Check the title: the AI wasn\'t sure (medium). Its best guess: "Tour du Rwanda 2027".');
  assert.equal(dropReason({ ...good, confidence: { ...good.confidence, title: "medium" } }, { now }), null);
});

test("unsure date with an upcoming best guess: pending_review with the guessed days", () => {
  const d = at({ confidence: { ...good.confidence, date: "low" } });
  assert.equal(d.status, "pending_review");
  assert.equal(d.reasons[0], "Check the date: the AI wasn't sure (low). Its best guess: 2027-02-20 to 2027-02-28.");
  assert.equal(at({ endsAt: null, confidence: { ...good.confidence, date: "medium" } }).reasons[0], "Check the date: the AI wasn't sure (medium). Its best guess: 2027-02-20.");
});

test("unsure place for an event: pending_review, with the guessed venue when there is one", () => {
  const d = at({ confidence: { ...good.confidence, location: "medium" } });
  assert.equal(d.status, "pending_review");
  assert.equal(d.reasons[0], 'Check the place: the AI wasn\'t sure (medium). Its best guess: "Amahoro National Stadium, Kigali". The page may list several venues.');
});

// The real finds dropped every run from tourdurwanda.rw/side-events and /the-race (Feb 2027, multi-stage, no single venue).
for (const title of ["Tour du Rwanda 2027", "One Day Classic", "Kigalian Classic", "Kigali Social Ride", "Youth Racing Cup"]) {
  test(`Tour du Rwanda case: "${title}" with no venue reaches review instead of being dropped`, () => {
    const l = { ...good, title, location: null, date: "2027-02-22T00:00:00+02:00", endsAt: null, dateOnly: true,
      confidence: { title: "high", date: "high", location: "low" },
      lastFixes: ["Set the location: type the area or address and tap the map to drop the pin."] };
    assert.equal(dropReason(l, { now }), null);
    const d = decideStatus(l, { now, moderation: OK });
    assert.equal(d.status, "pending_review");
    assert.deepEqual(d.reasons, [
      "Check the place: the AI wasn't sure (low). The page may list several venues.",
      "App check: Set the location: type the area or address and tap the map to drop the pin.",
    ]);
  });
}

test("KINA case: unsure date goes to review when the guess is upcoming, drops when there is none", () => {
  const kina = { ...good, category: "Arts & culture", title: "KINA Festival", sourceUrl: "https://www.ishyoartscentre.org/", endsAt: null };
  assert.equal(decideStatus({ ...kina, confidence: { ...good.confidence, date: "low" } }, { now, moderation: OK }).status, "pending_review");
  const none = decideStatus({ ...kina, date: null, confidence: { ...good.confidence, date: "low" } }, { now, moderation: OK });
  assert.equal(none.status, "drop");
  assert.match(none.reasons[0], /no date/i);
});

test("unsure place for a place: pending_review with the guessed address", () => {
  const kgm = { ...good, type: "place", category: "History & memorials", title: "Kigali Genocide Memorial", date: undefined, endsAt: undefined,
    location: { name: "KG 14 Ave, Gisozi", lat: -1.93, lng: 30.06 }, confidence: { title: "high", location: "medium" } };
  const d = decideStatus(kgm, { now, moderation: OK });
  assert.equal(d.status, "pending_review");
  assert.equal(d.reasons[0], 'Check the place: the AI wasn\'t sure (medium). Its best guess: "KG 14 Ave, Gisozi".');
});

test("several unsure fields give one reason each, before the moderator's", () => {
  const d = at({ confidence: { title: "low", date: "medium", location: "low" } }, { moderation: FLAG });
  assert.equal(d.status, "pending_review");
  assert.deepEqual(d.reasons.map((r) => r.split(":")[0]), ["Check the title", "Check the date", "Check the place", "AI moderator"]);
});

test("unsure and no image: needs_photo still wins, and the unsure reasons are kept", () => {
  const d = at({ image: null, confidence: { ...good.confidence, location: "low" } });
  assert.equal(d.status, "needs_photo");
  assert.match(d.reasons[0], /no image/);
  assert.ok(d.reasons.some((r) => r.startsWith("Check the place:")));
});

test("unsure listings never go live, even with auto_live on and a confident ok", () => {
  const d = at({ confidence: { ...good.confidence, date: "medium" } }, { autoLive: false });
  assert.equal(d.status, "pending_review");
  assert.match(d.reasons[0], /^Check the date/);
});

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

test("items: no place is fine (shops deliver nationwide); an unsure price goes to review with the guess", () => {
  const item = { ...good, type: "item", category: "Crafts", date: undefined, endsAt: undefined, price: 15000, location: null, confidence: { title: "high", price: "high", location: "low" } };
  assert.equal(decideStatus(item, { now, moderation: OK }).status, "live");
  const unsurePrice = decideStatus({ ...item, confidence: { title: "high", price: "medium" } }, { now, moderation: OK });
  assert.equal(unsurePrice.status, "pending_review");
  assert.equal(unsurePrice.reasons[0], "Check the price: the AI wasn't sure (medium). Its best guess: RWF 15,000.");
  const noPrice = decideStatus({ ...item, price: null, confidence: { title: "high", price: "low" } }, { now, moderation: OK });
  assert.equal(noPrice.status, "pending_review");
  assert.equal(noPrice.reasons[0], "Check the price: the AI wasn't sure (low).");
  assert.match(decideStatus({ ...item, confidence: { title: "low", price: "high" } }, { now, moderation: OK }).reasons[0], /^Check the title/);
});

// RCB calendar entries for events we already have from their own sites (production rows read 26 Dec 2026).
const PROD = [
  { id: "e-ahaic-2027", title: "Africa Health Agenda International Conference (AHAIC 2027)", starts_at: "2027-02-27T22:00:00+00:00", ends_at: "2027-03-02T22:00:00+00:00", address: "Kigali Convention Centre, Kimihurura, Kigali" },
  { id: "e-eapce-2027", title: "12th East African Petroleum Conference and Exhibition (EAPCE'27)", starts_at: "2027-03-08T22:00:00+00:00", ends_at: "2027-03-10T22:00:00+00:00", address: "Kigali Convention Centre, Kimihurura, Kigali" },
  { id: "l-df6df32a106f4d0fb302ce7dc4abe0a0", title: "Kigali International Peace Marathon 2027", starts_at: "2027-06-11T22:00:00+00:00", ends_at: "2027-06-12T22:00:00+00:00", address: "In front of Amahoro Stadium, Remera, Kigali" },
  { id: "l-347436d2d1ad40469e32901f7d2019a4", title: "Ubumuntu Arts Festival 2027", starts_at: "2027-07-11T22:00:00+00:00", ends_at: "2027-07-17T22:00:00+00:00", address: "Amphitheatre, Kigali Genocide Memorial, Gisozi, Kigali" },
  { id: "l-31771214aea6468fb7679cc9f18d78f9", title: "Inclusive FinTech Forum 2027", starts_at: "2027-03-15T22:00:00+00:00", ends_at: "2027-03-17T22:00:00+00:00", address: "Kigali (venue to be announced)" },
];
const rcb = (title, date, place, extra = {}) => ({ ...good, title, date, endsAt: null, location: { name: place, lat: null, lng: null }, ...extra });

test("the same event under another title on the same day (RCB vs the organiser's site) is a duplicate", () => {
  const cases = [
    [rcb("Africa Health Agenda International conference (AHAIC/ AMREF)", "2027-02-28T00:00:00+02:00", "Kigali Convention Centre"), "e-ahaic-2027"],
    [rcb("12th East African Petroleum Conference and Exhibition (EAPCE)", "2027-03-09T00:00:00+02:00", "Kigali, Rwanda"), "e-eapce-2027"],
    [rcb("Kigali International Peace Marathon", "2027-06-12T00:00:00+02:00", "Kigali Outdoor"), "l-df6df32a106f4d0fb302ce7dc4abe0a0"],
    [rcb("Ubumuntu Arts Festival", "2027-07-14T00:00:00+02:00", "Kigali Genocide Memorial"), "l-347436d2d1ad40469e32901f7d2019a4"],
  ];
  for (const [l, id] of cases) assert.match(dropReason(l, { now, existing: PROD }) || "", new RegExp(`Duplicate of listing ${id}`), l.title);
});

test("a month placeholder matches the same event anywhere in that month", () => {
  const l = rcb("Kigali International Peace Marathon", "2027-06-01T00:00:00+02:00", "Kigali", { dateMonthOnly: "2027-06" });
  assert.match(dropReason(l, { now, existing: PROD }), /Duplicate of listing l-df6df/);
});

test("different events that share a word or a day are not duplicates", () => {
  assert.equal(dropReason(rcb("Africa Fintech Summit", "2027-03-16T00:00:00+02:00", "KCC"), { now, existing: PROD }), null);
  assert.equal(dropReason(rcb("Africa Health Agenda International conference (AHAIC/ AMREF)", "2027-09-01T00:00:00+02:00", "KCC"), { now, existing: PROD }), null, "same title, another date");
  assert.equal(dropReason(rcb("Africa Nordic Health Summit", "2027-02-28T00:00:00+02:00", "KCC"), { now, existing: PROD }), null);
  assert.equal(dropReason(rcb("RWANDA CYCLING CUP", "2027-03-09T00:00:00+02:00", "Kigali"), { now, existing: [{ id: "x", title: "RWANDA DANCE NIGHT", starts_at: "2027-03-09T18:00:00+02:00", address: "Kigali" }] }), null);
});

test("a month-only date gets its own review reason, not 'the AI wasn't sure'", () => {
  const d = at({ date: "2027-05-01T00:00:00+02:00", endsAt: null, dateOnly: true, dateMonthOnly: "2027-05", confidence: { ...good.confidence, date: "low" } });
  assert.equal(d.status, "pending_review");
  assert.equal(d.reasons.length, 1);
  assert.match(d.reasons[0], /^Check the date: the source gives only the month \(May 2027\)\. 1 May is a placeholder/);
});
