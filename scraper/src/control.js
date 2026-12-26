// Admin control of the scraper (supabase/migrations/0006_scraper_control.sql):
// scrape_sources, scrape_settings and the scrape_runs queue, read and written
// with the service role key. Without Supabase settings the scraper falls back
// to sources.json and environment variables.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_MODELS } from "./providers/index.js";

export const DEFAULT_SETTINGS = Object.freeze({ interval_hours: 6, auto_live: true, provider: "groq", model: DEFAULT_MODELS.groq, paused: false });
const LOG_LINES = 200;
const LOG_LINE_CHARS = 300;

export const hasSupabase = (env) => Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);

/** Minimal PostgREST client. Never puts the key in an error message. */
export function rest({ url, key, fetchImpl = fetch }) {
  const base = url.replace(/\/+$/, "") + "/rest/v1/";
  const headers = { apikey: key, "Content-Type": "application/json", ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) };
  const call = async (method, path, body, prefer) => {
    const res = await fetchImpl(base + path, { method, headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    if (!res.ok) {
      const e = new Error(`${method} ${path.split("?")[0]} failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
      e.status = res.status;
      throw e;
    }
    return text ? JSON.parse(text) : null;
  };
  return {
    get: (path) => call("GET", path),
    post: (path, body) => call("POST", path, body, "return=representation"),
    patch: (path, body) => call("PATCH", path, body, "return=representation"),
  };
}

/** The scrape_* tables. */
export function controlDb({ url, key, fetchImpl = fetch }) {
  const db = rest({ url, key, fetchImpl });
  return {
    async getSettings() {
      const rows = await db.get("scrape_settings?select=*&id=eq.1");
      return normaliseSettings(rows?.[0]);
    },
    getSources: () => db.get("scrape_sources?select=*&order=id"),
    async nextQueuedRun() {
      const rows = await db.get("scrape_runs?select=*&status=eq.queued&order=requested_at.asc&limit=1");
      return rows?.[0] ?? null;
    },
    /** queued -> running. Null when the run is no longer queued (an admin cancelled it). */
    async claimRun(id, now = new Date()) {
      const rows = await db.patch(`scrape_runs?id=eq.${encodeURIComponent(id)}&status=eq.queued`, { status: "running", started_at: now.toISOString() });
      return rows?.[0] ?? null;
    },
    async lastScheduleRun() {
      const rows = await db.get("scrape_runs?select=id,requested_at,started_at,status&trigger=eq.schedule&order=requested_at.desc&limit=1");
      return rows?.[0] ?? null;
    },
    async createScheduleRun(now = new Date()) {
      const rows = await db.post("scrape_runs", { trigger: "schedule", status: "running", requested_at: now.toISOString(), started_at: now.toISOString() });
      return rows?.[0] ?? null;
    },
    finishRun: (id, fields) => db.patch(`scrape_runs?id=eq.${encodeURIComponent(id)}`, fields),
    /** Runs left 'running' by a worker that stopped mid-run (crash, restart, deploy). */
    failInterruptedRuns: (now = new Date()) => db.patch("scrape_runs?status=eq.running", {
      status: "failed", finished_at: now.toISOString(), error: "The worker stopped before this run finished (restart or crash).",
    }),
  };
}

export function normaliseSettings(row) {
  const s = { ...DEFAULT_SETTINGS, ...(row || {}) };
  const hours = Number(s.interval_hours);
  return {
    interval_hours: Number.isInteger(hours) && hours >= 1 && hours <= 168 ? hours : DEFAULT_SETTINGS.interval_hours,
    auto_live: s.auto_live !== false,
    provider: ["xai", "groq", "anthropic"].includes(s.provider) ? s.provider : DEFAULT_SETTINGS.provider,
    model: typeof s.model === "string" && s.model.trim() ? s.model.trim() : DEFAULT_SETTINGS.model,
    paused: s.paused === true,
  };
}

/** Settings when there is no Supabase: the environment, as before 0006. */
export function settingsFromEnv(env) {
  const provider = (env.SCRAPER_PROVIDER || DEFAULT_SETTINGS.provider).toLowerCase();
  return normaliseSettings({
    interval_hours: env.SCRAPE_INTERVAL_HOURS ? Number(env.SCRAPE_INTERVAL_HOURS) : undefined,
    provider,
    model: env.SCRAPER_MODEL || DEFAULT_MODELS[provider],
  });
}

/**
 * A scrape_sources row in the shape the pipeline uses. The table has no follow
 * pattern, type list or feed reader, so those come from the source with the same id in
 * sources.json when there is one; a new source with follow_links > 0 follows
 * links on its own site whose path starts like the source page's path.
 */
export function toPipelineSource(row, fileSources = []) {
  const file = fileSources.find((s) => s.id === row.id);
  const n = Number(row.follow_links) || 0;
  let follow;
  if (n > 0) {
    let pattern = file?.follow?.pattern;
    if (!pattern) {
      const path = new URL(row.url).pathname.replace(/\/+$/, "");
      pattern = `^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/[^?#]+`;
    }
    follow = { pattern, max: n };
  }
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    types: row.kind === "mixed" ? (file?.types ?? null) : [row.kind],
    enabled: row.enabled === true,
    imagesAllowed: row.images_allowed !== false,
    ...(follow ? { follow } : {}),
    // A JSON feed source (say the RCB calendar): how to read it and where the feed is, from sources.json.
    ...(file?.reader ? { reader: file.reader, feed: file.feed } : {}),
    note: row.notes ?? "",
  };
}

export function readFileSources(root) {
  return JSON.parse(readFileSync(join(root, "sources.json"), "utf8")).sources;
}

/**
 * Sources and settings for a run: from Supabase when SUPABASE_URL and the service key are set,
 * otherwise sources.json and the environment.
 * @returns {Promise<{sources: object[], settings: object, from: "supabase"|"file"}>}
 */
export async function loadConfig({ env = process.env, root, db = null, fetchImpl } = {}) {
  const fileSources = readFileSources(root);
  if (!db && hasSupabase(env)) db = controlDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, ...(fetchImpl ? { fetchImpl } : {}) });
  if (!db) return { sources: fileSources, settings: settingsFromEnv(env), from: "file" };
  const [rows, settings] = await Promise.all([db.getSources(), db.getSettings()]);
  return { sources: rows.map((r) => toPipelineSource(r, fileSources)), settings, from: "supabase" };
}

/** Keep the run log small enough for a jsonb column the admin panel shows. */
export function trimLog(lines) {
  const clean = lines.filter(Boolean).map((l) => String(l).slice(0, LOG_LINE_CHARS));
  return clean.length > LOG_LINES ? [...clean.slice(0, LOG_LINES - 1), `(${clean.length - LOG_LINES + 1} more lines not kept)`] : clean;
}
