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
  assert.deepEqual(post.body.check_result, { pass: true, fixes: [] });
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
  assert.deepEqual(post.body.check_result, { pass: false, fixes: ["AI moderator: The image is a sponsor logo, not the race."] });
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
    { ...base, title: "Maybe Race", sourceUrl: "https://a.rw/2", confidence: { ...base.confidence, title: "medium" } },
    { ...base, title: "Race Somewhere", sourceUrl: "https://a.rw/3", confidence: { ...base.confidence, location: "low" } },
    { ...base, title: "Race Some Day", sourceUrl: "https://a.rw/4", confidence: { ...base.confidence, date: "medium" } },
    { ...base, title: "Kigali Jazz Night", sourceUrl: "https://a.rw/5", date: "2027-01-20T18:00:00+02:00" },
  ];
  const r = await syncToSupabase(list, opts(sb, { moderate: g.moderate }));
  assert.equal(sb.calls.filter((c) => c.method === "POST").length, 0);
  assert.deepEqual(g.seen, []);
  assert.deepEqual(r.dropped.map((d) => d.title), ["Old Race", "Maybe Race", "Race Somewhere", "Race Some Day", "Kigali Jazz Night"]);
  assert.match(r.dropped[0].reason, /past/);
  assert.match(r.dropped[1].reason, /title/);
  assert.match(r.dropped[2].reason, /place/);
  assert.match(r.dropped[3].reason, /date/);
  assert.match(r.dropped[4].reason, /Duplicate of listing l-7/);
  assert.equal(r.dropped[0].source_url, "https://a.rw/1");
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
  const r = toRow({ ...base, imageCandidate: { url: "u", owner: "o" } }, "pending_review", ["x"]);
  assert.equal("id" in r, false);
  assert.deepEqual(r.image_candidate, { url: "u", owner: "o" });
  assert.deepEqual(r.check_result, { pass: false, fixes: ["x"] });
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
