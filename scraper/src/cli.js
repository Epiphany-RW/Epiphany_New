#!/usr/bin/env node
// npm run scrape [-- --source <id>] [--dry-run] [--push] [--fresh] [--no-geocode] [--model <id>] [--out <dir>] [--watch]
import { join, relative } from "node:path";
import { ROOT, runScrape, pickSources, llmFor } from "./run.js";
import { acquireLock } from "./lock.js";
import { Worker } from "./watch.js";
import { controlDb, hasSupabase, loadConfig } from "./control.js";

function parseArgs(argv) {
  const a = { sources: [], dryRun: false, push: false, fresh: false, geocode: true, photos: true, model: null, out: join(ROOT, "out"), watch: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--source") a.sources.push(argv[++i]);
    else if (k === "--dry-run") a.dryRun = true;
    else if (k === "--push") a.push = true;
    else if (k === "--fresh") a.fresh = true;
    else if (k === "--no-geocode") a.geocode = false;
    else if (k === "--no-photos") a.photos = false;
    else if (k === "--model") a.model = argv[++i];
    else if (k === "--out") a.out = argv[++i];
    else if (k === "--watch") a.watch = true;
    else if (k === "--help" || k === "-h") a.help = true;
    else throw new Error(`Unknown option ${k}. Try --help.`);
  }
  return a;
}

const HELP = `Epiphany scraper
  npm run scrape                      all enabled sources, with the AI (SCRAPER_PROVIDER=xai by default)
  npm run scrape -- --source <id>     one source (repeat for more)
  npm run scrape -- --dry-run         no AI calls: structured data only
  npm run scrape -- --push            also write to Supabase (live only when every auto-live rule holds)
  npm run scrape:watch                the worker: runs admin-queued runs and the schedule from Supabase (scrape_settings)
With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set, sources and settings come from the admin panel
(tables scrape_sources, scrape_settings); otherwise from sources.json and the environment.
Other: --fresh (ignore the page cache), --no-geocode, --no-photos (don't look for official event photos), --model <id>, --out <dir>`;

const LOCK = join(ROOT, ".cache", "scrape.lock");

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return console.log(HELP);
  const env = process.env;
  if ((args.push || args.watch) && !hasSupabase(env)) {
    throw new Error(`${args.watch ? "The worker" : "--push"} needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.`);
  }

  if (args.watch) {
    const db = controlDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });
    const execute = async ({ run }) => {
      const { sources, settings } = await loadConfig({ env, root: ROOT, db });
      const picked = pickSources(sources, run.source_id ? [run.source_id] : []);
      const llm = llmFor(settings, { env, model: args.model }); // throws (run marked failed) if the key is missing
      return runScrape({ ...args, dryRun: false, push: true }, { env, llm, sources: picked, settings });
    };
    console.log(`${new Date().toISOString()} worker started: checking scrape_runs every 60 s; schedule and AI settings come from scrape_settings`);
    const w = new Worker({ db, execute, lockFile: LOCK });
    w.start();
    const stop = () => { console.log(`${new Date().toISOString()} stopping`); w.stop(); process.exit(0); };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    return;
  }

  const lock = acquireLock(LOCK);
  if (!lock) {
    console.log("Another scraper run is in progress (see .cache/scrape.lock). Nothing done.");
    return;
  }
  try {
    const { sources, settings, from } = await loadConfig({ env, root: ROOT });
    const picked = pickSources(sources, args.sources);
    const llm = args.dryRun ? null : llmFor(settings, { env, model: args.model });
    console.log(`Sources and settings from ${from === "supabase" ? "Supabase (admin panel)" : "sources.json and the environment"}${llm ? `; AI ${llm.provider}/${llm.model}` : "; no AI (dry run)"}${args.push && !settings.auto_live ? "; auto-live is off" : ""}`);
    const r = await runScrape(args, { env, llm, sources: picked, settings });
    for (const s of r.stats.sources || []) console.log(`${s.id}: ${s.pages} page(s), ${s.found} found${s.skippedPast ? `, ${s.skippedPast} past skipped` : ""}${s.errors.length ? `, problems: ${s.errors.join("; ")}` : ""}`);
    for (const w of r.stats.warnings || []) console.log(`Warning: ${w}`);
    for (const p of [...(r.stats.photos?.log || []), ...(r.backfill?.log || [])]) console.log(p);
    for (const e of r.push?.errors || []) console.log(`Supabase error: ${e}`);
    if (r.file) console.log(`Wrote ${relative(process.cwd(), r.file) || r.file}`);
    console.log(`${new Date().toISOString()} ${r.summary}`);
    if (r.push?.errors?.length) process.exitCode = 1;
  } finally {
    lock.release();
  }
}

main().catch((e) => {
  console.error(`${new Date().toISOString()} Error: ${e.message}`);
  process.exitCode = 1;
});
