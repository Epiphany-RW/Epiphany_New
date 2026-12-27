import { test } from "node:test";
import assert from "node:assert/strict";
import { syncToSupabase, toRow } from "../src/output.js";

const now = new Date("2026-12-10T12:00:00+02:00");
const base = {
  type: "event", category: "Sports", title: "Tour du Rwanda 2027",
  description: "Eight days of international road cycling across Rwanda, finishing in Kigali.",
  date: "2027-02-20T00:00:00+02:00", location: { name: "Kigali", lat: -1.95, lng: 30.1 }, price: 0,
  image: "https://tourdurwanda.rw/og.png", imageAllowed: true, photoCredit: { author: "Tour du Rwanda", sourceUrl: "https://tourdurwanda.rw/" },
  sourceName: "Tour du Rwanda", sourceUrl: "https://tourdurwanda.rw/the-race", source: "scraped", descriptionOwnWords: true,
  confidence: { title: "high", date: "high", location: "high" }, lastFixes: [], reviewNotes: [], eventStatus: "scheduled",
};

function fakeSupabase(rows) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const method = opts.method || "GET";
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ url: String(url), method, body, headers: opts.headers });
    if (method === "GET") return new Response(JSON.stringify(String(url).includes("offset=0") ? rows : []), { status: 200 });
    return new Response(null, { status: method === "POST" ? 201 : 204 });
  };
  return { calls, fetchImpl };
}

// Stand-in for Grok: the moderator's verdict per title.
const grok = (verdicts = {}) => {
  const seen = [];
  const moderate = async (l) => {
    seen.push(l.title);
    const v = verdicts[l.title] ?? { verdict: "ok", reasons: [], confidence: "high" };
    if (v instanceof Error) throw v;
    return { ...v, usage: { input_tokens: 100, output_tokens: 10 } };
  };
  return { moderate, seen };
};
const opts = (sb, extra = {}) => ({ url: "https://x.supabase.co", key: "sb_secret_x", fetchImpl: sb.fetchImpl, now, ...extra });

test("rules pass and Grok says ok: inserted live", async () => {
  const sb = fakeSupabase([]);
  const g = grok();
  const r = await syncToSupabase([base], opts(sb, { moderate: g.moderate }));
  const post = sb.calls.find((c) => c.method === "POST");
  assert.equal(post.body.status, "live");
  assert.equal(post.body.source, "scraped");
  assert.deepEqual(post.body.check_result, { pass: true, fixes: [], flags: [] });
  assert.equal(r.insertedLive, 1);
  assert.deepEqual(g.seen, ["Tour du Rwanda 2027"]);
  assert.equal(r.moderation.calls, 1);
});

test("Grok flags it: pending_review with Grok's reasons in check_result", async () => {
  const sb = fakeSupabase([]);
  const g = grok({ "Tour du Rwanda 2027": { verdict: "flag", reasons: ["The image is a sponsor logo, not the race."], confidence: "high" } });
  const r = await syncToSupabase([base], opts(sb, { moderate: g.moderate }));
  const post = sb.calls.find((c) => c.method === "POST");
  assert.equal(post.body.status, "pending_review");
  assert.deepEqual(post.body.check_result, { pass: false, fixes: ["AI moderator: The image is a sponsor logo, not the race."], flags: ["AI moderator: The image is a sponsor logo, not the race."] });
  assert.equal(r.insertedReview, 1);
  assert.equal(r.flagged, 1);
});

test("a failed moderation call is treated as a flag, never as ok", async () => {
  const sb = fakeSupabase([]);
  const g = grok({ "Tour du Rwanda 2027": new Error("HTTP 503") });
  const r = await syncToSupabase([base], opts(sb, { moderate: g.moderate }));
  assert.equal(sb.calls.find((c) => c.method === "POST").body.status, "pending_review");
  assert.equal(r.moderation.failed, 1);
});

test("auto_live false: a listing Grok passes goes to pending_review", async () => {
  const sb = fakeSupabase([]);
  const r = await syncToSupabase([base], opts(sb, { moderate: grok().moderate, autoLive: false }));
  const post = sb.calls.find((c) => c.method === "POST");
  assert.equal(post.body.status, "pending_review");
  assert.match(post.body.check_result.fixes[0], /Auto-live is off/);
  assert.equal(r.insertedLive, 0);
});

test("no image on the page: stored as needs_photo, not queued for review", async () => {
  const sb = fakeSupabase([]);
  const r = await syncToSupabase([{ ...base, image: null, photoCredit: null }], opts(sb, { moderate: grok().moderate }));
  const post = sb.calls.find((c) => c.method === "POST");
  assert.equal(post.body.status, "needs_photo");
  assert.equal(post.body.image, null);
  assert.equal(r.insertedNeedsPhoto, 1);
  assert.equal(r.insertedReview, 0);
});

test("drops are not stored and not sent to Grok; each is logged with its reason", async () => {
  const sb = fakeSupabase([{ id: "l-7", type: "event", title: "Kigali Jazz Night", starts_at: "2027-01-20T18:00:00+02:00", address: "Kigali", source: "operator", source_url: null, status: "live" }]);
  const g = grok();
  const list = [
    { ...base, title: "Old Race", sourceUrl: "https://a.rw/1", date: "2026-11-01T10:00:00+02:00" },
    { ...base, title: "Unknown", sourceUrl: "https://a.rw/2" },
    { ...base, title: "Race Some Day", sourceUrl: "https://a.rw/4", date: null, confidence: { ...base.confidence, date: "low" } },
    { ...base, title: "Kigali Jazz Night", sourceUrl: "https://a.rw/5", date: "2027-01-20T18:00:00+02:00" },
  ];
  const r = await syncToSupabase(list, opts(sb, { moderate: g.moderate }));
  assert.equal(sb.calls.filter((c) => c.method === "POST").length, 0);
  assert.deepEqual(g.seen, []);
  assert.deepEqual(r.dropped.map((d) => d.title), ["Old Race", "Unknown", "Race Some Day", "Kigali Jazz Night"]);
  assert.match(r.dropped[0].reason, /past/);
  assert.match(r.dropped[1].reason, /No title/);
  assert.match(r.dropped[2].reason, /No date/);
  assert.match(r.dropped[3].reason, /Duplicate of listing l-7/);
  assert.equal(r.dropped[0].source_url, "https://a.rw/1");
});

test("unsure title, date or place: stored as pending_review with the reasons in check_result.flags for the Review page", async () => {
  const sb = fakeSupabase([]);
  const g = grok();
  const list = [
    { ...base, title: "Maybe Race", sourceUrl: "https://a.rw/2", confidence: { ...base.confidence, title: "medium" } },
    { ...base, title: "Race Somewhere", sourceUrl: "https://a.rw/3", location: null, confidence: { ...base.confidence, location: "low" } },
    { ...base, title: "Race Some Day", sourceUrl: "https://a.rw/4", confidence: { ...base.confidence, date: "medium" } },
  ];
  const r = await syncToSupabase(list, opts(sb, { moderate: g.moderate }));
  const posts = sb.calls.filter((c) => c.method === "POST").map((c) => c.body);
  assert.deepEqual(posts.map((p) => p.status), ["pending_review", "pending_review", "pending_review"]);
  assert.equal(r.insertedReview, 3);
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(g.seen, ["Maybe Race", "Race Somewhere", "Race Some Day"], "the moderator still checks them");
  assert.equal(posts[0].check_result.flags[0], 'Check the title: the AI wasn\'t sure (medium). Its best guess: "Maybe Race".');
  assert.equal(posts[1].check_result.flags[0], "Check the place: the AI wasn't sure (low). The page may list several venues.");
  assert.equal(posts[2].check_result.flags[0], "Check the date: the AI wasn't sure (medium). Its best guess: 2027-02-20.");
  for (const p of posts) assert.deepEqual(p.check_result.fixes, p.check_result.flags);
  assert.ok(r.decisions[1].startsWith("pending_review: Race Somewhere (Check the place"));
});

test("Grok's reasons also reach check_result.flags, and a live row has none", async () => {
  const sb = fakeSupabase([]);
  const g = grok({ "Flagged Race": { verdict: "flag", reasons: ["Looks like an advert."], confidence: "high" } });
  await syncToSupabase([base, { ...base, title: "Flagged Race", sourceUrl: "https://a.rw/9" }], opts(sb, { moderate: g.moderate }));
  const posts = sb.calls.filter((c) => c.method === "POST").map((c) => c.body);
  assert.deepEqual(posts[0].check_result, { pass: true, fixes: [], flags: [] });
  assert.deepEqual(posts[1].check_result.flags, ["AI moderator: Looks like an advert."]);
});

// p-kgm is an admin seed row (0001_init.sql): no source_url, address "Gisozi, Kigali".
const kgmRow = { id: "p-kgm", type: "place", title: "Kigali Genocide Memorial", starts_at: null, ends_at: null, address: "Gisozi, Kigali", price: null, source: "admin", source_url: null, status: "live" };
const kgmFound = { ...base, type: "place", category: "History & memorials", title: "The Kigali Genocide Memorial", date: undefined, endsAt: undefined,
  location: { name: "KG 14 Ave, Gisozi, Kigali", lat: -1.93, lng: 30.06 }, price: null, sourceName: "Kigali Genocide Memorial", sourceUrl: "https://kgm.rw/visit/",
  confidence: { title: "high", location: "medium" }, eventStatus: undefined };

test("KGM case: a place with the same title as an admin listing is that listing: no insert, no write, not dropped", async () => {
  const sb = fakeSupabase([kgmRow]);
  const g = grok();
  const r = await syncToSupabase([kgmFound], opts(sb, { moderate: g.moderate }));
  assert.equal(sb.calls.filter((c) => c.method !== "GET").length, 0, "admin rows are never changed");
  assert.equal(r.unchanged, 1);
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(g.seen, []);
  assert.match(r.decisions[0], /already listed as p-kgm/);
});

test("place title match ignores case, punctuation and \"the\"", async () => {
  for (const title of ["KIGALI GENOCIDE MEMORIAL", "Kigali Genocide Memorial.", "the kigali-genocide memorial"]) {
    const sb = fakeSupabase([kgmRow]);
    const r = await syncToSupabase([{ ...kgmFound, title }], opts(sb));
    assert.equal(r.unchanged, 1, title);
    assert.equal(sb.calls.filter((c) => c.method === "POST").length, 0, title);
  }
});

test("a place taken down by an admin is not re-inserted when found again by title", async () => {
  const sb = fakeSupabase([{ ...kgmRow, status: "removed" }]);
  const r = await syncToSupabase([kgmFound], opts(sb));
  assert.equal(sb.calls.filter((c) => c.method !== "GET").length, 0);
  assert.equal(r.skippedRemoved, 1);
});

test("a scraped place found again under another page with the same title is updated, not re-inserted", async () => {
  const row = { ...kgmRow, id: "s-1", source: "scraped", source_url: "https://kgm.rw/old/", price: 1000 };
  const sb = fakeSupabase([row]);
  const r = await syncToSupabase([{ ...kgmFound, price: 0 }], opts(sb));
  assert.equal(sb.calls.filter((c) => c.method === "POST").length, 0);
  const patch = sb.calls.find((c) => c.method === "PATCH");
  assert.match(patch.url, /id=eq\.s-1/);
  assert.deepEqual(patch.body, { price: 0 }, "only the facts the sync already updates");
  assert.equal(r.updated, 1);
});

test("a scraped place from the same page under a new title is the same listing", async () => {
  const sb = fakeSupabase([{ ...kgmRow, id: "s-2", title: "Visit the memorial", source: "scraped", source_url: kgmFound.sourceUrl }]);
  const r = await syncToSupabase([kgmFound], opts(sb));
  assert.equal(sb.calls.filter((c) => c.method !== "GET").length, 0);
  assert.equal(r.unchanged, 1);
});

test("events are not matched by title alone: same title on another day is a new listing", async () => {
  const sb = fakeSupabase([{ id: "e-1", type: "event", title: "Tour du Rwanda 2027", starts_at: "2027-05-01T00:00:00+02:00", address: "Kigali", price: 0, source: "admin", source_url: null, status: "live" }]);
  const r = await syncToSupabase([base], opts(sb));
  assert.equal(sb.calls.filter((c) => c.method === "POST").length, 1);
  assert.equal(r.unchanged, 0);
});

test("two places with the same title in one run: the second is a duplicate, never a PATCH of the row just inserted", async () => {
  const sb = fakeSupabase([]);
  const r = await syncToSupabase([kgmFound, { ...kgmFound, sourceUrl: "https://other.rw/kgm", location: { name: "Gisozi", lat: -1.93, lng: 30.06 } }], opts(sb));
  assert.equal(sb.calls.filter((c) => c.method === "PATCH").length, 0, "never PATCH id=(this run)");
  assert.equal(sb.calls.filter((c) => c.method === "POST").length, 1);
  assert.equal(r.dropped.length, 1);
  assert.match(r.dropped[0].reason, /Duplicate of a place found earlier in this run/);
});

test("same source_url: updates a changed date and price instead of inserting", async () => {
  const sb = fakeSupabase([{ id: "l-1", type: "event", title: "Tour du Rwanda 2027", starts_at: "2027-02-21T00:00:00+02:00", price: 5000, address: "Kigali", source: "scraped", source_url: base.sourceUrl, status: "live" }]);
  const r = await syncToSupabase([base], { url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl, now });
  assert.equal(sb.calls.filter((c) => c.method === "POST").length, 0);
  const patch = sb.calls.find((c) => c.method === "PATCH");
  assert.match(patch.url, /id=eq\.l-1/);
  assert.equal(patch.body.starts_at, base.date);
  assert.equal(patch.body.price, 0);
  assert.equal(r.updated, 1);
});

test("same source_url and nothing changed: no write", async () => {
  const sb = fakeSupabase([{ id: "l-1", type: "event", title: "Tour du Rwanda 2027", starts_at: "2027-02-19T22:00:00+00:00", price: 0, address: "Kigali", source: "scraped", source_url: base.sourceUrl, status: "live" }]);
  const r = await syncToSupabase([base], { url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl, now });
  assert.equal(sb.calls.filter((c) => c.method !== "GET").length, 0);
  assert.equal(r.unchanged, 1);
});

test("a cancellation on the source takes the row down", async () => {
  const sb = fakeSupabase([{ id: "l-1", type: "event", title: "Tour du Rwanda 2027", starts_at: base.date, price: 0, address: "Kigali", source: "scraped", source_url: base.sourceUrl, status: "live" }]);
  await syncToSupabase([{ ...base, eventStatus: "cancelled" }], { url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl, now });
  const patch = sb.calls.find((c) => c.method === "PATCH");
  assert.equal(patch.body.status, "removed");
  assert.ok(patch.body.check_result.fixes.some((f) => /cancel/i.test(f)));
});

test("rows edited by admins or operators (not source 'scraped') are never touched", async () => {
  const sb = fakeSupabase([{ id: "l-9", type: "event", title: "Tour du Rwanda 2027", starts_at: "2027-03-01T00:00:00+02:00", price: 1, address: "Kigali", source: "admin", source_url: base.sourceUrl, status: "live" }]);
  await syncToSupabase([base], { url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl, now });
  assert.equal(sb.calls.filter((c) => c.method === "PATCH").length, 0);
  const post = sb.calls.find((c) => c.method === "POST");
  assert.equal(post.body.status, "pending_review");
});

test("toRow carries image_candidate and has no id", () => {
  const r = toRow({ ...base, imageCandidate: { url: "https://tourdurwanda.rw/c.jpg", owner: "o" } }, "pending_review", ["x"]);
  assert.equal("id" in r, false);
  assert.deepEqual(r.image_candidate, { url: "https://tourdurwanda.rw/c.jpg", owner: "o" });
  assert.deepEqual(r.check_result, { pass: false, fixes: ["x"], flags: ["x"] });
});

test("ends_at is written on insert", async () => {
  const sb = fakeSupabase([]);
  await syncToSupabase([{ ...base, endsAt: "2027-02-28T00:00:00+02:00" }], { url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl, now });
  const post = sb.calls.find((c) => c.method === "POST");
  const row = Array.isArray(post.body) ? post.body[0] : post.body;
  assert.equal(row.ends_at, "2027-02-28T00:00:00+02:00");
});

test("a changed or newly stated end updates the row; the same end does not", async () => {
  const row = { id: "l-1", type: "event", title: "Tour du Rwanda 2027", starts_at: base.date, ends_at: null, price: 0, address: "Kigali", source: "scraped", source_url: base.sourceUrl, status: "live" };
  let sb = fakeSupabase([row]);
  await syncToSupabase([{ ...base, endsAt: "2027-02-28T00:00:00+02:00" }], { url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl, now });
  assert.equal(sb.calls.find((c) => c.method === "PATCH").body.ends_at, "2027-02-28T00:00:00+02:00");
  sb = fakeSupabase([{ ...row, ends_at: "2027-02-27T22:00:00+00:00" }]);
  const r = await syncToSupabase([{ ...base, endsAt: "2027-02-28T00:00:00+02:00" }], { url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl, now });
  assert.equal(r.unchanged, 1);
  assert.ok(sb.calls[0].url.includes("ends_at"), "ends_at is read back for comparison");
});

test("a source page that isn't https is skipped with a reason, before the AI check (0015 allows only https links)", async () => {
  const sb = fakeSupabase([]);
  const g = grok();
  const r = await syncToSupabase([{ ...base, sourceUrl: "http://tourdurwanda.rw/the-race" }], opts(sb, { moderate: g.moderate }));
  assert.equal(sb.calls.filter((c) => c.method === "POST").length, 0);
  assert.equal(r.dropped.length, 1);
  assert.match(r.dropped[0].reason, /https/);
  assert.deepEqual(g.seen, []);
});

// RCB calendar entries (aggregated: true) next to the organisers' own pages.
const rcbEntry = (patch = {}) => ({
  ...base, title: "12th East African Petroleum Conference and Exhibition (EAPCE)", date: "2027-03-09T00:00:00+02:00", endsAt: null,
  location: { name: "Kigali, Rwanda", lat: -1.95, lng: 30.06 }, image: null, photoCredit: null, price: null,
  sourceName: "Rwanda Convention Bureau", sourceUrl: "https://eapce.eac.int/", aggregated: true, descriptionOwnWords: false, ...patch,
});
const organiserRow = { id: "e-eapce-2027", type: "event", title: "12th East African Petroleum Conference and Exhibition (EAPCE'27)", starts_at: "2027-03-08T22:00:00+00:00", ends_at: "2027-03-10T22:00:00+00:00", address: "Kigali Convention Centre, Kimihurura, Kigali", source: "scraped", source_name: "East African Petroleum Conference and Exhibition (EAPCE'27)", source_url: "https://eapce.eac.int/", status: "live" };

test("an RCB entry pointing at an organiser's page never updates the organiser's row; it is dropped as the same event", async () => {
  // RCB says 10 March, inside the organiser's 9 to 11 March: same event, and the organiser's date is kept.
  const sb = fakeSupabase([organiserRow]);
  const r = await syncToSupabase([rcbEntry({ date: "2027-03-10T00:00:00+02:00" })], opts(sb));
  assert.equal(sb.calls.filter((c) => c.method !== "GET").length, 0, "no PATCH of e-eapce-2027, no insert");
  assert.equal(r.updated, 0);
  assert.match(r.dropped[0].reason, /Duplicate of listing e-eapce-2027/);
  const sb2 = fakeSupabase([organiserRow]);
  const r2 = await syncToSupabase([rcbEntry()], opts(sb2));
  assert.equal(sb2.calls.filter((c) => c.method !== "GET").length, 0);
  assert.match(r2.dropped[0].reason, /Duplicate of listing e-eapce-2027/);
});

test("in one run, the organiser's own listing wins over the RCB entry for the same event", async () => {
  const own = { ...base, title: "Africa Health Agenda International Conference (AHAIC 2027)", date: "2027-02-28T00:00:00+02:00", endsAt: "2027-03-03T00:00:00+02:00", sourceName: "AHAIC", sourceUrl: "https://ahaic.org/" };
  const fromRcb = rcbEntry({ title: "Africa Health Agenda International conference (AHAIC/ AMREF)", date: "2027-02-28T00:00:00+02:00", sourceUrl: "https://rcb.rw/events" });
  const sb = fakeSupabase([]);
  const r = await syncToSupabase([fromRcb, own], opts(sb));
  const posts = sb.calls.filter((c) => c.method === "POST");
  assert.deepEqual(posts.map((p) => p.body.source_url), ["https://ahaic.org/"]);
  assert.match(r.dropped[0].reason, /Duplicate of listing \(this run\)/);
});

test("a month-only date never overwrites the date on a row the scraper stored earlier", async () => {
  const row = { id: "l-bal", type: "event", title: "BAL", starts_at: "2027-05-16T18:00:00+00:00", ends_at: null, address: null, source: "scraped", source_name: "Rwanda Convention Bureau", source_url: "https://rcb.rw/events", status: "needs_photo" };
  const sb = fakeSupabase([row]);
  const r = await syncToSupabase([rcbEntry({ title: "BAL", date: "2027-05-01T00:00:00+02:00", dateMonthOnly: "2027-05", sourceUrl: "https://rcb.rw/events" })], opts(sb));
  assert.equal(sb.calls.filter((c) => c.method === "PATCH").length, 0);
  assert.equal(r.unchanged, 1);
});

test("a found photo another listing in Supabase already uses is not used: stored as needs_photo", async () => {
  const sb = fakeSupabase([{ id: "e-1", type: "event", title: "Kigali Jazz Night", starts_at: "2027-01-10T18:00:00+02:00", address: "Kigali", source: "scraped", source_url: "https://jazz.rw/", status: "live", image: "https://cdn.org/share.jpg?w=1200" }]);
  const l = { ...base, title: "Africa Health ExCon 2027", sourceUrl: "https://rcb.rw/events", image: "https://cdn.org/share.jpg", imageFrom: "photo-finder",
    photoCredit: { author: "X", license: "Official event image, shown with credit; removed if the owner asks", licenseUrl: null, sourceUrl: "https://cdn.org/" } };
  const r = await syncToSupabase([l], opts(sb, { moderate: grok().moderate }));
  const post = sb.calls.find((c) => c.method === "POST");
  assert.equal(post.body.status, "needs_photo");
  assert.equal(post.body.image, null);
  assert.equal(post.body.photo_credit, null);
  assert.equal(r.insertedNeedsPhoto, 1);
  assert.ok(r.decisions.some((d) => /already used by/.test(d)));
});

test("existing rows are read with their image, for that check", async () => {
  const sb = fakeSupabase([]);
  await syncToSupabase([base], opts(sb, { moderate: grok().moderate }));
  assert.match(sb.calls[0].url, /select=[^&]*\bimage\b/);
});
