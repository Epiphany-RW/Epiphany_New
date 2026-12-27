// Photo search (Tobi, 27 Dec 2026): an optional web-search step after the photo finder. Many events (say
// the Rwanda Convention Bureau calendar) come with no link to the event's own site, so the finder has no
// page to look at. This step searches the web for the event, keeps only results that look like the
// event's or organiser's own site, and runs the finder's usual checks on those pages.
//
// - Off unless BRAVE_SEARCH_API_KEY is set (src/brave.js). Runs in the Needs a photo backfill only.
// - Query: "<title without the year>" <year> Kigali, then <ACRONYM> <year> Kigali if that found nothing.
// - Only the top 5 result URLs are used. Never the finder's blocked sites (competitors, configured sources,
//   social, search, stock, news, aggregators, shorteners, tag/search pages, http) and never an
//   encyclopedia, forum, document host or travel site. Domains named after the event's acronym or title
//   words are tried first; at most 3 pages per search.
// - The page must name the event (its acronym in capitals, or most of the title's telling words) AND the
//   event's year, in its title, og:title, og:description or text. Then the finder's image checks.
// - Brave's results are used once, in memory: never stored, logged or shown. What is kept is the page we
//   fetched ourselves and took the photo from (its address is the photo credit's sourceUrl, as for the
//   finder) and counts. A reason stored in check_result keeps no search result address.
// - Budget: 10 searches a run, 300 a month (counted in .cache/web-search-usage.json), and each listing is
//   searched at most once every 7 days (check_result.photoSearch.webAt).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { extractMeta, htmlToText } from "./html.js";
import { normText, kigaliDay } from "./validate.js";
import { searchProviderFromEnv } from "./brave.js";

export const SEARCH_LIMIT_PER_RUN = 10;
export const SEARCH_LIMIT_PER_MONTH = 300;
export const SEARCH_RETRY_DAYS = 7;
const RESULTS_USED = 5;
const PAGES_PER_SEARCH = 3;

// Not an organiser's own site, on top of the finder's lists.
const SEARCH_NEVER = ["wikipedia.org", "wikimedia.org", "wikidata.org", "reddit.com", "quora.com", "medium.com", "substack.com",
  "researchgate.net", "academia.edu", "scribd.com", "issuu.com", "slideshare.net", "tripadvisor.com", "tripadvisor.co.uk",
  "booking.com", "expedia.com", "airbnb.com", "github.com"];
const DOCUMENT = /\.(pdf|docx?|pptx?|xlsx?)$/i;

// Words that don't say which event it is.
const GENERIC = new Set(("the and for with from into international national regional conference congress summit forum meeting " +
  "assembly general africa african rwanda kigali east west global world association society annual edition event events expo " +
  "exhibition festival workshop symposium convention week days series official").split(" "));

const bare = (h) => String(h || "").toLowerCase().replace(/^www\./, "");
const compact = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The event's acronyms (ICAE, IBCM9, ACP-i, BAL) and telling title words (agricultural, economists). */
export function eventClues(title) {
  const t = String(title || "");
  const letterWords = t.match(/[A-Za-z]+/g) || [];
  const shouting = t === t.toUpperCase() && letterWords.length > 2;
  const acronyms = [];
  if (!shouting) {
    for (const w of t.match(/(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)?(?![A-Za-z0-9])/g) || []) {
      const caps = (w.match(/[A-Z]/g) || []).length;
      const len = w.replace(/-/g, "").length;
      if (caps < 2 || len < 2 || len > 10 || /^[IVXLC]+$/.test(w) || GENERIC.has(w.toLowerCase()) || acronyms.includes(w)) continue;
      acronyms.push(w);
    }
  }
  const acr = new Set(acronyms.map(compact));
  const words = [...new Set(normText(t).split(" ").filter((w) => w.length >= 4 && !/\d/.test(w) && !GENERIC.has(w) && !acr.has(w)))];
  return { acronyms, words };
}

/** The event's year in Kigali, or null. */
export function eventYear(l) {
  if (l?.dateMonthOnly) return String(l.dateMonthOnly).slice(0, 4);
  const d = kigaliDay(l?.date);
  return /^\d{4}/.test(d) ? d.slice(0, 4) : null;
}

/** The searches for one event, in order; none when it has no year or nothing telling to search for. */
export function searchQueries(l) {
  const year = eventYear(l);
  const { acronyms, words } = eventClues(l?.title);
  if (!year || (!acronyms.length && words.length < 2)) return [];
  const title = String(l.title).replace(/["'“”‘’]/g, " ").replace(/\b(19|20)\d{2}\b/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
  const out = [`"${title}" ${year} Kigali`];
  if (acronyms.length) out.push(`${acronyms[0]} ${year} Kigali`);
  return out;
}

function acronymPattern(a) {
  const m = a.match(/^(.*?[A-Za-z])(\d*)$/);
  const letters = esc(m[1]).replace(/\\?-/g, "[-\\s]?");
  return new RegExp(`(?<![A-Za-z0-9])${letters}${m[2] ? `\\s*${m[2]}` : ""}(?![A-Za-z])`, "gi");
}

/** Null when the page is clearly about this event (names it, and its year); otherwise why not. */
export function aboutEvent(html, l) {
  const year = eventYear(l);
  const { acronyms, words } = eventClues(l?.title);
  const m = extractMeta(html);
  const all = [m.title, m.ogTitle, m.ogDescription, htmlToText(html).slice(0, 200000)].filter(Boolean).join("\n");
  const byAcronym = acronyms.some((a) => (all.match(acronymPattern(a)) || []).some((hit) => (hit.match(/[A-Z]/g) || []).length >= 2));
  const text = ` ${normText(all)} `;
  const need = Math.min(words.length, Math.max(2, Math.ceil(words.length * 0.6)));
  const byWords = words.length >= 2 && words.filter((w) => text.includes(` ${w} `)).length >= need;
  if (!byAcronym && !byWords) return `the page does not name this event (${[...acronyms, ...words].join(", ") || "no clues"})`;
  if (!year || !new RegExp(`(?<!\\d)${year}(?!\\d)`).test(all)) return `the page does not mention ${year || "the event's year"}`;
  return null;
}

/** True when the listing (a stored row) was never searched for, or last searched `days` ago or more. */
export function dueForSearch(row, now = new Date(), days = SEARCH_RETRY_DAYS) {
  const t = Date.parse(row?.check_result?.photoSearch?.webAt ?? "");
  return Number.isNaN(t) || now.getTime() - t >= days * 24 * 3600e3;
}

/** How many searches may still be made: per run in memory, per calendar month (UTC) in a small file. */
export class SearchBudget {
  constructor({ perRun = SEARCH_LIMIT_PER_RUN, perMonth = SEARCH_LIMIT_PER_MONTH, file = null, now = () => new Date() } = {}) {
    Object.assign(this, { perRun, perMonth, file, now, run: 0, mem: null, problem: null });
  }

  #usage() {
    const month = this.now().toISOString().slice(0, 7);
    let u = this.mem;
    if (this.file) {
      try { u = JSON.parse(readFileSync(this.file, "utf8")); } catch { u = null; }
    }
    return u && u.month === month && Number.isInteger(u.queries) ? u : { month, queries: 0 };
  }

  /** Use one search; false when the run's or the month's limit is reached (or the count can't be saved). */
  take() {
    if (this.run >= this.perRun) return false;
    const u = this.#usage();
    if (u.queries >= this.perMonth) return false;
    const next = { month: u.month, queries: u.queries + 1 };
    if (this.file) {
      try {
        mkdirSync(dirname(this.file), { recursive: true });
        writeFileSync(this.file, JSON.stringify(next));
      } catch (e) {
        this.problem = `the monthly search count could not be saved (${e.code || e.message}), so no search was made`;
        return false;
      }
    } else {
      this.mem = next;
    }
    this.run++;
    return true;
  }
}

/** A refusal reason without any address in it (it may be stored, and search results must not be). */
const withoutUrls = (s) => String(s).replace(/^\S+ redirects to \S+?: /, "it redirects: ").replace(/^https?:\/\/\S+?: /, "").replace(/https?:\/\/\S+/g, "(address)");

export class WebPhotoSearch {
  /**
   * @param {{provider:{search(q:string, o?:object):Promise<string[]>}, finder:import("./photos.js").PhotoFinder, budget?:SearchBudget}} opts
   */
  constructor({ provider, finder, budget = new SearchBudget() }) {
    Object.assign(this, { provider, finder, budget, queries: 0, searched: 0, stopped: null });
  }

  /** Why a result is not the organiser's own page, or null. */
  resultBlock(url) {
    const why = this.finder.blockReason(url);
    if (why) return why;
    const u = new URL(url);
    const h = bare(u.hostname);
    if (SEARCH_NEVER.some((d) => h === d || h.endsWith("." + d))) return "an encyclopedia, forum, document or travel site";
    if (DOCUMENT.test(u.pathname)) return "a document, not a web page";
    return null;
  }

  /** The usable results, the ones on a domain named after the event first. */
  rank(urls, l, seen = new Set()) {
    const { acronyms, words } = eventClues(l.title);
    const acr = acronyms.flatMap((a) => [compact(a), compact(a).replace(/\d+$/, "")]).filter((a) => a.length >= 3);
    const keep = [];
    let skipped = 0;
    for (const [i, url] of urls.entries()) {
      if (typeof url !== "string" || seen.has(url) || keep.some((k) => k.url === url)) continue;
      if (this.resultBlock(url)) { skipped++; continue; }
      const host = bare(new URL(url).hostname).split(".").slice(0, -1).map(compact).join(" ");
      const score = (acr.some((a) => host.includes(a)) ? 2 : 0) + words.filter((w) => host.includes(w)).length;
      keep.push({ url, score, i });
    }
    keep.sort((a, b) => b.score - a.score || a.i - b.i);
    return { keep: keep.map((k) => k.url), skipped };
  }

  /** @returns {Promise<{found:boolean, searched:boolean, reason?:string, via?:string}>} */
  async searchFor(l) {
    if (this.stopped) return { found: false, searched: false, reason: `web search not run: ${this.stopped}` };
    const queries = searchQueries(l);
    if (!queries.length) return { found: false, searched: false, reason: "web search not run: no year, or no acronym or telling words in the title to search for" };
    let searched = false;
    let results = 0;
    let skipped = 0;
    let checked = 0;
    const why = new Set();
    const seen = new Set();
    for (const q of queries) {
      if (!this.budget.take()) {
        if (this.budget.problem) this.stopped = this.budget.problem;
        if (!searched) return { found: false, searched: false, reason: `web search not run: ${this.budget.problem || "the search budget for this run or month is used up"}` };
        break;
      }
      if (!searched) this.searched++;
      searched = true;
      this.queries++;
      let urls;
      try {
        urls = (await this.provider.search(q, { count: RESULTS_USED })).slice(0, RESULTS_USED);
      } catch (e) {
        why.add(`the search failed: ${withoutUrls(e.message)}`);
        if (e.stop) { this.stopped = e.message; break; }
        continue;
      }
      results += urls.length;
      const r = this.rank(urls, l, seen);
      skipped += r.skipped;
      for (const url of r.keep.slice(0, PAGES_PER_SEARCH)) {
        seen.add(url);
        checked++;
        const reasons = [];
        const hit = await this.finder.fromPage(url, reasons, (html) => aboutEvent(html, l));
        if (hit) return { ...hit, searched: true, via: "web search" };
        for (const x of reasons) why.add(withoutUrls(x));
      }
    }
    const detail = why.size ? `: ${[...why].slice(0, 4).join("; ")}` : "";
    return { found: false, searched, reason: `web search: ${results} results, ${skipped} not an official site, ${checked} pages checked, no usable photo${detail}` };
  }

  /**
   * Search for every event in `listings` that still has no image; found photos are set on the listings
   * with the finder's credit and dedupe rules.
   * @param {object[]} listings
   * @param {{taken?: Map<string,string>}} [opts]
   */
  async findAll(listings, { taken = new Map() } = {}) {
    const r = await this.finder.findAll(listings, { taken, lookup: (l) => this.searchFor(l) });
    return { ...r, queries: this.queries, stopped: this.stopped };
  }
}

/**
 * The search step when BRAVE_SEARCH_API_KEY is set, otherwise null (feature off, silently).
 * @param {{env?:object, finder:object, budget?:SearchBudget, fetchImpl?:Function}} opts
 */
export function webPhotoSearchFromEnv({ env = process.env, finder, budget, fetchImpl }) {
  const provider = searchProviderFromEnv(env, fetchImpl ? { fetchImpl } : {});
  return provider ? new WebPhotoSearch({ provider, finder, budget }) : null;
}
