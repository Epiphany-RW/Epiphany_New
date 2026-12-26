import { test } from "node:test";
import assert from "node:assert/strict";
import { readRcbFeed, isMonthPlaceholder, eventPageUrl, RCB_CALENDAR } from "../src/rcb.js";
import { runSources } from "../src/pipeline.js";
import { decideStatus } from "../src/decide.js";
import { checkListing } from "../src/check.js";

const now = new Date("2026-12-26T12:00:00+02:00");

// Shapes copied from https://rcb.rw/api/cms/events (read 26 Dec 2026).
const ICCA = {
  title: "66th International Congress and Convention Association (ICCA) Congress",
  description: "First African host city since 2004, highlighting the continent's growing MICE (Meetings, Incentives, Conferences, and Exhibitions) leadership.",
  date: "2027-10-24", location: "Kigali Convention Centre",
  website: "https://www.iccaworld.org/news/post/announcing-the-next-icca-congresses-kigali-2027-and-muscat-2028/",
  month: 10, year: 2027, id: "476",
};
const AHAIC = {
  title: "Africa Health Agenda International conference (AHAIC/ AMREF)",
  description: "The Africa Health Agenda International Conference (AHAIC) is a biennial event convened by Amref Health Africa.\n\nExpected delegates: 1500\nDates: 2027-02-28 to 2027-03-03",
  date: "2027-02-28", location: "KCC", website: "https://amref.org/tag/africa-health-agenda-international-conference/", month: 2, year: 2027, id: "470",
};
const MALARIA = {
  title: "Multilateral Initiative on Malaria",
  description: "The Multilateral Initiative on Malaria Society will be convening the 9th Pan-African Malaria Conference(PAMC) in April 2027 in Kigali, Rwanda.\n\n\n",
  date: "2027-04-01", location: "Kigali Convention Centre", website: "https://www.mim-africa.org/pamc-9-registration", month: 4, year: 2027, id: "472",
};
const PAST = { title: "Kigali International Peace Marathon", description: "Annual marathon.", date: "2026-06-14", location: "Kigali Outdoor", month: 6, year: 2026, id: "447" };

const read = (items) => readRcbFeed({ items }, { now });

test("a normal future event maps to an event listing credited to RCB", () => {
  const { listings } = read([ICCA]);
  assert.equal(listings.length, 1);
  const l = listings[0];
  assert.equal(l.type, "event");
  assert.equal(l.title, ICCA.title);
  assert.equal(l.date, "2027-10-24T00:00:00+02:00");
  assert.equal(l.dateOnly, true);
  assert.equal(l.dateMonthOnly, undefined);
  assert.equal(l.confidence.date, "high");
  assert.equal(l.location.name, "Kigali Convention Centre");
  assert.equal(l.location.lat, null, "the pipeline geocodes it like any other source");
  assert.equal(l.confidence.location, "high");
  assert.equal(l.sourceName, "Rwanda Convention Bureau");
  assert.equal(l.sourceUrl, ICCA.website, "the event's own https page");
  assert.equal(l.image, null, "the feed has no images; none are invented");
  assert.equal(l.descriptionOwnWords, false);
  assert.equal(l.aggregated, true);
  assert.equal(l.category, "Business & tech");
});

test("'Dates: A to B' in the description gives the end; KCC is spelled out", () => {
  const l = read([AHAIC]).listings[0];
  assert.equal(l.date, "2027-02-28T00:00:00+02:00");
  assert.equal(l.endsAt, "2027-03-03T00:00:00+02:00");
  assert.equal(l.location.name, "Kigali Convention Centre");
});

test("a month placeholder (1 April for 'in April 2027') is held with a date note, never a real date", () => {
  const l = read([MALARIA]).listings[0];
  assert.equal(l.dateMonthOnly, "2027-04");
  assert.equal(l.confidence.date, "low");
  assert.equal(l.endsAt, null);
  assert.equal(isMonthPlaceholder(MALARIA), true);
  assert.equal(isMonthPlaceholder({ ...MALARIA, description: "Dates: 2027-04-01 to 2027-04-03" }), false, "the 1st is confirmed in the text");
  assert.equal(isMonthPlaceholder({ ...MALARIA, description: "Opens on 1 April 2027." }), false);
  assert.equal(isMonthPlaceholder(ICCA), false);
  const d = decideStatus({ ...l, image: "https://x.rw/a.jpg", lastFixes: [] }, { now, preview: true });
  assert.notEqual(d.status, "live");
  assert.ok(d.reasons.some((r) => /only the month \(April 2027\)/.test(r) && /placeholder/.test(r)), d.reasons.join(" | "));
});

test("a month placeholder is still upcoming during that month", () => {
  const mid = new Date("2027-04-15T12:00:00+02:00");
  assert.equal(readRcbFeed({ items: [MALARIA] }, { now: mid }).listings.length, 1);
  assert.equal(readRcbFeed({ items: [MALARIA] }, { now: new Date("2027-05-01T08:00:00+02:00") }).listings.length, 0);
});

test("past events are skipped and counted, not listed", () => {
  const r = read([PAST, ICCA]);
  assert.deepEqual(r.listings.map((l) => l.title), [ICCA.title]);
  assert.equal(r.skippedPast, 1);
});

test("an http, wrapped, placeholder or unrelated website falls back to the RCB calendar", () => {
  assert.equal(eventPageUrl("http://www.iccaworld.org/icca-2027", ICCA.title), RCB_CALENDAR);
  assert.equal(eventPageUrl("https://example.com/fintech-summit", "Fintech Innovation Summit"), RCB_CALENDAR);
  assert.equal(eventPageUrl("https://gateway.aos.rw/fmlurlsvc/?fewReq=x&url=https%3a%2f%2fwww.masharikifestival.org", "Mashariki African Film Festival 2026"), RCB_CALENDAR);
  assert.equal(eventPageUrl("https://rwandadcb.org/participate?role=volunteer", "Rwanda Diplomatic Charity Bazaar (RDCB) 2026"), RCB_CALENDAR);
  assert.equal(eventPageUrl("undefined", "BAL"), RCB_CALENDAR);
  assert.equal(eventPageUrl("", "BAL"), RCB_CALENDAR);
  // Matches by acronym, initials or a distinctive word.
  assert.equal(eventPageUrl("https://www.mim-africa.org/pamc-9-registration", MALARIA.title), "https://www.mim-africa.org/pamc-9-registration");
  assert.equal(eventPageUrl("https://eaglsummit.org/", "The East Africa Governance and Leadership Summit"), "https://eaglsummit.org/");
  assert.equal(eventPageUrl("https://www.moveafrika.org/", "Move Africa - Global Citizen"), "https://www.moveafrika.org/");
  const l = read([{ ...ICCA, website: "http://www.iccaworld.org/icca-2027" }]).listings[0];
  assert.equal(l.sourceUrl, RCB_CALENDAR);
});

test("missing fields: no title or no valid date is skipped; no venue or description still lists, for review", () => {
  const r = read([
    { id: "1", title: "  ", date: "2027-05-10" },
    { id: "2", title: "Some Congress 2027", date: "soon" },
    { id: "3", title: "BAL", description: "Expected delegates: 500.", date: "2027-05-01", location: "", month: 5, year: 2027 },
    { id: "4", title: "Africa Society for Blood Transfusion (AfSBT) Congress 2027", date: "2027-03-15", location: "KCC TBC" },
  ]);
  assert.equal(r.skippedInvalid, 2);
  const bal = r.listings.find((l) => l.title === "BAL");
  assert.equal(bal.location, null);
  assert.equal(bal.dateMonthOnly, "2027-05");
  const afsbt = r.listings.find((l) => /AfSBT/.test(l.title));
  assert.equal(afsbt.description, "");
  assert.equal(afsbt.location.name, "Kigali Convention Centre");
  assert.equal(afsbt.confidence.location, "medium", "venue 'TBC' on the source");
  for (const l of r.listings) {
    const d = decideStatus({ ...l, lastFixes: checkListing(l).fixes.map((f) => f.text) }, { now, preview: true });
    assert.equal(d.status, "needs_photo");
    assert.ok(d.reasons.length > 1, "review reasons are kept with needs_photo");
  }
});

test("pipeline: a source with reader rcb-json fetches the feed once and lists future events", async () => {
  const got = [];
  const fetcher = {
    async get(url) {
      got.push(url);
      return { status: 200, url, body: JSON.stringify({ items: [ICCA, PAST, MALARIA] }), aiInputAllowed: true };
    },
  };
  const sources = [{ id: "rcb-events", name: "Rwanda Convention Bureau", url: RCB_CALENDAR, reader: "rcb-json", feed: "https://rcb.rw/api/cms/events", enabled: true, types: ["event"] }];
  let aiCalled = false;
  const r = await runSources({ sources, fetcher, geocoder: { async geocode() { return { lat: -1.95, lng: 30.09 }; } }, now, dryRun: false, extract: async () => { aiCalled = true; return { listings: [] }; } });
  assert.deepEqual(got, ["https://rcb.rw/api/cms/events"]);
  assert.equal(aiCalled, false, "feed entries are not sent to the AI");
  assert.deepEqual(r.listings.map((l) => l.title).sort(), [ICCA.title, MALARIA.title].sort());
  assert.equal(r.stats.sources[0].skippedPast, 1);
  assert.equal(r.stats.dropped.length, 0, "past feed entries don't flood the run log");
  const icca = r.listings.find((l) => l.title === ICCA.title);
  assert.equal(icca.location.lat, -1.95);
  assert.equal(icca.decision.status, "needs_photo");
});

test("pipeline: a feed that isn't JSON is a source error, not a crash", async () => {
  const fetcher = { async get(url) { return { status: 200, url, body: "<html>maintenance</html>", aiInputAllowed: true }; } };
  const sources = [{ id: "rcb-events", name: "Rwanda Convention Bureau", url: RCB_CALENDAR, reader: "rcb-json", feed: "https://rcb.rw/api/cms/events", enabled: true }];
  const r = await runSources({ sources, fetcher, geocoder: null, now, dryRun: true });
  assert.equal(r.listings.length, 0);
  assert.match(r.stats.sources[0].errors[0], /not JSON/);
  assert.equal(r.stats.failedSources, 1);
});
