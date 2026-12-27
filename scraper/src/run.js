// One scraper run: sources -> listings -> JSON file (+ Supabase with --push) -> one log line.
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Fetcher } from "./fetcher.js";
import { Geocoder } from "./geocode.js";
import { runSources } from "./pipeline.js";
import { extractListings } from "./ai.js";
import { makeLLM, estimateCostUsd, DEFAULT_MODELS } from "./providers/index.js";
import { moderateListing } from "./moderate.js";
import { readFileSources } from "./control.js";
import { buildReport, writeReport, syncToSupabase } from "./output.js";
import { PhotoFinder } from "./photos.js";
import { backfillPhotos } from "./backfill.js";
import { webPhotoSearchFromEnv, SearchBudget } from "./photosearch.js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function addUsage(total, u = {}) {
  for (const k of ["input_tokens", "output_tokens"]) total[k] = (total[k] || 0) + (u[k] || 0);
}

/** AI answers cached on disk by content hash, so an unchanged page is never paid for twice. */
function diskCache(dir) {
  mkdirSync(dir, { recursive: true });
  return {
    get: (k) => (existsSync(join(dir, k + ".json")) ? JSON.parse(readFileSync(join(dir, k + ".json"), "utf8")) : undefined),
    set: (k, v) => writeFileSync(join(dir, k + ".json"), JSON.stringify(v)),
  };
}

/** Pick sources by id (all when ids is empty). A source picked by id runs even if it is switched off. */
export function pickSources(all, ids = []) {
  if (!ids.length) return all;
  const unknown = ids.filter((id) => !all.some((s) => s.id === id));
  if (unknown.length) throw new Error(`No source with id: ${unknown.join(", ")}.`);
  return all.filter((s) => ids.includes(s.id)).map((s) => ({ ...s, enabled: true }));
}

export function loadSources(ids = []) {
  return pickSources(readFileSources(ROOT), ids);
}

/**
 * The AI client for a run, from the admin settings (provider, model); --model wins.
 * A model meant for the other provider (say grok-* with provider anthropic) falls back to that provider's default.
 */
export function llmFor(settings, { env = process.env, model, fetchImpl } = {}) {
  // Only a Groq key on the server but the panel still says xAI (before 0012 runs): use Groq.
  if (settings.provider === "xai" && !env.XAI_API_KEY && env.GROQ_API_KEY) settings = { ...settings, provider: "groq", model: DEFAULT_MODELS.groq };
  let m = model || settings.model;
  // A model name left over from another provider falls back to this provider's default.
  const owner = /^grok/i.test(m) ? "xai" : /^claude/i.test(m) ? "anthropic" : "groq";
  const wrong = owner !== settings.provider;
  if (wrong) m = DEFAULT_MODELS[settings.provider];
  return makeLLM({ env: { ...env, SCRAPER_PROVIDER: settings.provider }, model: m, ...(fetchImpl ? { fetchImpl } : {}) });
}

/** Checks settings before a run starts, so the watcher fails fast instead of every 6 hours. */
export function prepare(args, env = process.env) {
  const llm = args.dryRun ? null : makeLLM({ env, model: args.model });
  if (args.push && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error("--push needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.");
  }
  return { llm };
}

/**
 * @param {{sources:string[], dryRun:boolean, push:boolean, fresh:boolean, geocode:boolean, model?:string, out:string}} args
 * @returns {Promise<{summary:string, file:string, stats:object, push:object|null, listings:object[]}>}
 */
export async function runScrape(args, { env = process.env, log = console.log, llm, sources, settings = { auto_live: true } } = {}) {
  sources = sources ?? loadSources(args.sources);
  if (!sources.some((s) => s.enabled)) return { summary: "No enabled sources to run.", stats: {}, push: null, listings: [], counts: { pages: 0, found: 0, failed_sources: 0, live: 0, pending: 0, updated: 0 }, log: [] };
  if (!args.dryRun && !llm) ({ llm } = prepare(args, env));

  const cache = join(ROOT, ".cache");
  const fetcher = new Fetcher({ cacheDir: join(cache, "pages"), useCache: !args.fresh, maxAgeMs: 5 * 3600e3 });
  const geocoder = args.geocode ? new Geocoder({ cacheFile: join(cache, "geocode.json") }) : null;
  const aiCache = diskCache(join(cache, "ai"));
  const extract = llm ? ({ page, hints }) => extractListings({ llm, page, hints, cache: aiCache }) : undefined;

  // The photo finder knows every configured source (sources.json, including competitors switched off,
  // plus the admin table's rows for this run), so it never takes a picture from one of their sites.
  const photoFinder = args.photos === false ? null : new PhotoFinder({ fetcher, sources: [...readFileSources(ROOT), ...sources] });
  const { listings, stats } = await runSources({ sources, fetcher, geocoder, dryRun: args.dryRun, extract, log, photoFinder });
  const mode = args.dryRun ? "dry-run (structured data only, no AI)" : `ai (${llm.provider}/${llm.model})`;
  const file = writeReport(buildReport(listings, { mode, stats }), args.out);

  let push = null;
  if (args.push) {
    const moderate = llm ? (l) => moderateListing({ llm, listing: l, cache: aiCache }) : null;
    push = await syncToSupabase(listings, { url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, autoLive: settings.auto_live !== false, moderate });
    addUsage(stats.usage, push.moderation.usage);
  }

  // Events already waiting in Needs a photo: try the finder again (20 a run, each at most once a day).
  let backfill = null;
  if (args.push && photoFinder) {
    try {
      const moderate = llm ? (l) => moderateListing({ llm, listing: l, cache: aiCache }) : null;
      // Optional web search for the ones still without a photo: off unless BRAVE_SEARCH_API_KEY is set.
      const webSearch = webPhotoSearchFromEnv({ env, finder: photoFinder, budget: new SearchBudget({ file: join(cache, "web-search-usage.json") }) });
      backfill = await backfillPhotos({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, finder: photoFinder, autoLive: settings.auto_live !== false, moderate, webSearch });
      addUsage(stats.usage, backfill.moderation.usage);
      if (backfill.errors.length) push.errors.push(...backfill.errors);
    } catch (e) {
      if (e.fatal) throw e;
      push.errors.push(`photo backfill failed: ${e.message}`);
    }
  }
  const photosLine = !photoFinder ? "photos: finder off"
    : backfill ? `photos found ${push.insertedWithFoundPhoto + backfill.found} (${push.insertedWithFoundPhoto} on new listings, ${backfill.found} of ${backfill.tried} waiting ones tried), still need a photo ${Math.max(0, backfill.waiting - backfill.found)}${backfill.webSearch ? `, web search ${backfill.webSearch.queries} searches (${backfill.webSearch.found} found)` : ""}`
      : `photos found ${stats.photos.found}, still need a photo ${stats.photos.stillNeedPhoto}${args.push ? "" : " (this run, not pushed)"}`;

  const enabled = stats.sources.length;
  const cost = llm ? estimateCostUsd(llm.model, stats.usage) : 0;
  const parts = [
    `run ${push?.errors?.length ? "finished with errors" : "ok"}: ${enabled} sources (${stats.failedSources} failed), ${stats.pagesFetched} pages`,
    `found ${stats.found}, kept ${listings.length} (dropped ${stats.droppedPast} past, ${stats.droppedDuplicates} duplicate), ready for live ${stats.readyForLive}`,
    photosLine,
    push ? `supabase: +${push.insertedLive} live, +${push.insertedReview} review (${push.flagged} flagged by AI), +${push.insertedNeedsPhoto} need a photo, ${push.dropped.length} dropped, ${push.updated} updated, ${push.unchanged} unchanged${settings.auto_live === false ? " (auto-live off)" : ""}${push.errors.length ? `, ${push.errors.length} errors` : ""}` : "supabase: not pushed",
    llm
      ? `ai: ${llm.provider}/${llm.model} ${stats.aiCalls + (push?.moderation.calls || 0) + (backfill?.moderation.calls || 0)} calls, ${stats.aiCached + (push?.moderation.cached || 0) + (backfill?.moderation.cached || 0)} cached, tokens in ${stats.usage.input_tokens || 0} out ${stats.usage.output_tokens || 0}${cost != null ? `, about $${cost.toFixed(3)}` : ""}`
      : `ai: off, ${stats.pagesNeedingAi} pages would go to the AI (about ${stats.estimatedAiInputTokens} input tokens)`,
  ];
  const summary = parts.join(" | ");

  const logs = join(ROOT, "logs");
  mkdirSync(logs, { recursive: true });
  appendFileSync(join(logs, "runs.jsonl"), JSON.stringify({
    at: new Date().toISOString(), mode, summary,
    sources: stats.sources, warnings: stats.warnings, dropped: [...stats.dropped, ...(push?.dropped || [])], push, photos: stats.photos, backfill, usage: stats.usage, file,
  }) + "\n");
  const counts = {
    pages: stats.pagesFetched, found: stats.found, failed_sources: stats.failedSources,
    live: push?.insertedLive ?? 0, pending: push?.insertedReview ?? 0, updated: push?.updated ?? 0,
  };
  const runLog = [
    ...stats.sources.map((s) => `${s.id}: ${s.pages} page(s), ${s.found} found${s.skippedPast ? `, ${s.skippedPast} past skipped` : ""}${s.errors.length ? `, problems: ${s.errors.join("; ")}` : ""}`),
    ...stats.warnings.map((w) => `warning: ${w}`),
    ...stats.dropped.map((d) => `dropped: ${d.title} (${d.reason}) ${d.source_url}`),
    ...(push?.dropped || []).map((d) => `dropped: ${d.title} (${d.reason}) ${d.source_url}`),
    ...stats.photos.log,
    ...(push?.decisions || []),
    ...(backfill?.log || []),
    ...(push?.errors || []).map((e) => `supabase error: ${e}`),
  ];
  return { summary, file, stats, push, backfill, listings, counts, log: runLog };
}
