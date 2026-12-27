// Try the web photo search for one event, without writing anything to Supabase:
//   node --env-file=.env src/try-photo-search.js "International Conference of Agricultural Economists (ICAE)" 2027-08-15
// Needs BRAVE_SEARCH_API_KEY. Uses at most 2 searches, counted in the same monthly budget as the worker.
// Prints only the outcome (the photo, the page it is on, the credit, or why none); not the search results.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Fetcher } from "./fetcher.js";
import { PhotoFinder } from "./photos.js";
import { readFileSources } from "./control.js";
import { webPhotoSearchFromEnv, SearchBudget } from "./photosearch.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const [title, day] = process.argv.slice(2);
if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(day || "")) {
  console.error('Usage: node --env-file=.env src/try-photo-search.js "<event title>" <YYYY-MM-DD>');
  process.exit(2);
}
const fetcher = new Fetcher({ cacheDir: join(ROOT, ".cache", "pages"), maxAgeMs: 5 * 3600e3 });
const finder = new PhotoFinder({ fetcher, sources: readFileSources(ROOT) });
const budget = new SearchBudget({ perRun: 2, file: join(ROOT, ".cache", "web-search-usage.json") });
const search = webPhotoSearchFromEnv({ finder, budget });
if (!search) {
  console.error("BRAVE_SEARCH_API_KEY is not set, so the web search is off.");
  process.exit(1);
}
const listing = { type: "event", title, date: `${day}T00:00:00+02:00`, image: null, reviewNotes: [], confidence: {} };
const r = await search.findAll([listing]);
const x = r.results[0];
console.log(`searches used: ${r.queries}${r.stopped ? ` (stopped: ${r.stopped})` : ""}`);
if (x?.found) {
  console.log(`photo: ${listing.image}\npage: ${listing.photoPage} (${listing.photoFrom})\ncredit: ${JSON.stringify(listing.photoCredit)}`);
} else {
  console.log(`no photo: ${x?.reason ?? "not looked for"}`);
}
