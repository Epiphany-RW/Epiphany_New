import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { controlDb, loadConfig, toPipelineSource, normaliseSettings, settingsFromEnv } from "../src/control.js";
import { pickSources, llmFor } from "../src/run.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Fake PostgREST: answers by table name, records every call. */
function fakeRest(tables) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    const table = u.pathname.split("/").pop();
    calls.push({ url: String(url), method: opts.method || "GET", headers: opts.headers, body: opts.body ? JSON.parse(opts.body) : null });
    const rows = tables[table];
    if (!rows) return new Response(JSON.stringify({ message: "relation does not exist" }), { status: 404 });
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  return { calls, fetchImpl };
}

const SOURCE_ROWS = [
  { id: "kwita-izina", name: "Kwita Izina", url: "https://kwitaizina.rw/", kind: "event", enabled: true, images_allowed: true, follow_links: 0, notes: "Official site" },
  { id: "inema-arts-center", name: "Inema Arts Center", url: "https://inemaartcenter.com/", kind: "mixed", enabled: false, images_allowed: false, follow_links: 0, notes: null },
  { id: "azizi-life-shop", name: "Azizi Life", url: "https://www.azizilife.com/shop", kind: "item", enabled: true, images_allowed: true, follow_links: 5, notes: "" },
  { id: "new-venue", name: "New Venue", url: "https://venue.rw/events/", kind: "event", enabled: true, images_allowed: true, follow_links: 3, notes: "Added by an admin" },
];

test("with Supabase set, sources and settings are read from scrape_sources and scrape_settings", async () => {
  const sb = fakeRest({ scrape_sources: SOURCE_ROWS, scrape_settings: [{ id: 1, interval_hours: 12, auto_live: false, provider: "anthropic", model: "claude-haiku-5-5", paused: true }] });
  const env = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x" };
  const c = await loadConfig({ env, root: ROOT, fetchImpl: sb.fetchImpl });
  assert.equal(c.from, "supabase");
  assert.deepEqual(c.settings, { interval_hours: 12, auto_live: false, provider: "anthropic", model: "claude-haiku-5-5", paused: true });
  assert.deepEqual(c.sources.map((s) => [s.id, s.enabled, s.imagesAllowed]), [
    ["kwita-izina", true, true], ["inema-arts-center", false, false], ["azizi-life-shop", true, true], ["new-venue", true, true],
  ]);
  // The service key goes in the apikey header only (new sb_secret_ keys are not JWTs).
  assert.equal(sb.calls[0].headers.apikey, "sb_secret_x");
  assert.equal(sb.calls[0].headers.Authorization, undefined);
});

test("without Supabase settings, sources come from sources.json and settings from the environment", async () => {
  const c = await loadConfig({ env: { SCRAPER_PROVIDER: "anthropic", SCRAPE_INTERVAL_HOURS: "3" }, root: ROOT });
  assert.equal(c.from, "file");
  assert.ok(c.sources.some((s) => s.id === "tour-du-rwanda"));
  assert.equal(c.settings.interval_hours, 3);
  assert.equal(c.settings.provider, "anthropic");
  assert.equal(c.settings.model, "claude-haiku-5-5");
  assert.equal(c.settings.auto_live, true);
});

test("a source row in pipeline shape: kind, follow pattern from sources.json, or the page's own path for a new source", () => {
  const file = [{ id: "azizi-life-shop", types: ["item"], follow: { pattern: "^/products/[a-z0-9-]+$", max: 12 } }, { id: "inema-arts-center", types: ["place", "event"] }];
  assert.deepEqual(toPipelineSource(SOURCE_ROWS[2], file).follow, { pattern: "^/products/[a-z0-9-]+$", max: 5 });
  assert.deepEqual(toPipelineSource(SOURCE_ROWS[1], file).types, ["place", "event"]);
  assert.deepEqual(toPipelineSource(SOURCE_ROWS[0], file).types, ["event"]);
  assert.equal(toPipelineSource(SOURCE_ROWS[0], file).follow, undefined);
  const fresh = toPipelineSource(SOURCE_ROWS[3], file);
  assert.equal(fresh.follow.max, 3);
  assert.ok(new RegExp(fresh.follow.pattern).test("/events/umuganura-night"));
  assert.ok(!new RegExp(fresh.follow.pattern).test("/about"));
  assert.equal(toPipelineSource({ ...SOURCE_ROWS[0], images_allowed: null }).imagesAllowed, true, "images default to on");
});

test("bad or missing settings fall back to the defaults", () => {
  assert.deepEqual(normaliseSettings(undefined), { interval_hours: 6, auto_live: true, provider: "groq", model: "openai/gpt-oss-120b", paused: false });
  assert.equal(normaliseSettings({ interval_hours: 500 }).interval_hours, 6);
  assert.equal(normaliseSettings({ provider: "openai" }).provider, "groq");
  assert.equal(settingsFromEnv({}).model, "openai/gpt-oss-120b");
  assert.equal(settingsFromEnv({ SCRAPER_PROVIDER: "xai" }).model, "grok-4.3");
});

test("the run's provider and model come from the settings; a model for the other provider falls back", () => {
  const env = { XAI_API_KEY: "x", ANTHROPIC_API_KEY: "a" };
  const x = llmFor({ provider: "xai", model: "grok-4.20-0309-non-reasoning" }, { env });
  assert.deepEqual([x.provider, x.model], ["xai", "grok-4.20-0309-non-reasoning"]);
  const g = llmFor({ provider: "groq", model: "grok-4.3" }, { env: { GROQ_API_KEY: "g" } });
  assert.deepEqual([g.provider, g.model], ["groq", "openai/gpt-oss-120b"]);
  assert.throws(() => llmFor({ provider: "groq", model: "openai/gpt-oss-120b" }, { env: {} }), /GROQ_API_KEY is not set/);
  const a = llmFor({ provider: "anthropic", model: "grok-4.3" }, { env });
  assert.deepEqual([a.provider, a.model], ["anthropic", "claude-haiku-5-5"]);
  assert.throws(() => llmFor({ provider: "xai", model: "grok-4.3" }, { env: {} }), /XAI_API_KEY is not set/);
});

test("pickSources: one source by id (even if switched off), all when none given, a clear error for an unknown id", () => {
  const all = [{ id: "a", enabled: true }, { id: "b", enabled: false }];
  assert.deepEqual(pickSources(all, []), all);
  assert.deepEqual(pickSources(all, ["b"]), [{ id: "b", enabled: true }]);
  assert.throws(() => pickSources(all, ["zzz"]), /No source with id: zzz/);
});

test("claimRun only moves a run that is still queued (so a cancelled run is never started)", async () => {
  const sb = fakeRest({ scrape_runs: [] });
  const db = controlDb({ url: "https://x.supabase.co", key: "sb_secret_x", fetchImpl: sb.fetchImpl });
  assert.equal(await db.claimRun("r-1", new Date("2026-12-10T10:00:00Z")), null);
  const call = sb.calls[0];
  assert.equal(call.method, "PATCH");
  assert.ok(call.url.includes("id=eq.r-1") && call.url.includes("status=eq.queued"));
  assert.deepEqual(call.body, { status: "running", started_at: "2026-12-10T10:00:00.000Z" });
  assert.equal(call.headers.Prefer, "return=representation");
});

test("the queue lookups ask for the oldest queued run and the latest scheduled run", async () => {
  const sb = fakeRest({ scrape_runs: [] });
  const db = controlDb({ url: "https://x.supabase.co", key: "k", fetchImpl: sb.fetchImpl });
  await db.nextQueuedRun();
  await db.lastScheduleRun();
  assert.match(sb.calls[0].url, /status=eq\.queued.*order=requested_at\.asc.*limit=1/);
  assert.match(sb.calls[1].url, /trigger=eq\.schedule.*order=requested_at\.desc.*limit=1/);
});

test("a table row keeps the reader and feed of the sources.json entry with the same id", () => {
  const s = toPipelineSource({ id: "rcb-events", name: "Rwanda Convention Bureau", url: "https://rcb.rw/events", kind: "event", enabled: true, images_allowed: true, follow_links: 0, notes: "" },
    [{ id: "rcb-events", reader: "rcb-json", feed: "https://rcb.rw/api/cms/events" }]);
  assert.equal(s.reader, "rcb-json");
  assert.equal(s.feed, "https://rcb.rw/api/cms/events");
  assert.equal(toPipelineSource(SOURCE_ROWS[0], []).reader, undefined);
});

test("sources.json: the RCB feed is on, and the resale marketplaces are recorded as competitors, switched off", () => {
  const all = JSON.parse(readFileSync(join(ROOT, "sources.json"), "utf8")).sources;
  const rcb = all.find((s) => s.id === "rcb-events");
  assert.equal(rcb.enabled, true);
  assert.equal(rcb.reader, "rcb-json");
  assert.equal(rcb.feed, "https://rcb.rw/api/cms/events");
  assert.deepEqual(rcb.types, ["event"]);
  for (const id of ["rwandamart", "tuma250", "murukali"]) {
    const c = all.find((s) => s.id === id);
    assert.equal(c?.enabled, false, id);
    assert.match(c.note, /treated as a competitor \(Tobi, 26 Dec 2026\)\. Do not scrape\./);
  }
});
