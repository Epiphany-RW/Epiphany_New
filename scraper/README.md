# Epiphany scraper

Finds real upcoming events, places and things to buy in Rwanda on public web pages and turns them into Epiphany listings. Every listing carries the `sourceUrl` of the page it came from, and every field comes from that page. Admins control it from the admin panel: which sources it reads, how often it runs, whether listings may go live without review, and the AI provider and model. They can also start a run by hand.

## What it does

1. **Fetch** each enabled source. It checks `robots.txt` first and skips anything disallowed, identifies itself as `EpiphanyBot/0.1`, waits at least 2 seconds between requests to the same site (longer if the site asks for a `Crawl-delay`), and caches pages in `.cache/` for 5 hours.
2. **Read structured data first.** Many shops and event sites put `schema.org` Event, Place or Product data (JSON-LD) in the page. That gives title, dates (start and end), price, image, address and cancellations with no AI.
3. **Ask the AI only for what is missing.** Pages without that data, and descriptions that must be written in our own words, go to the AI: xAI Grok by default (`grok-4.3`), or Claude. The answer must fit a fixed listing format, and the scraper checks it again: the image must be one that is on the page, the category must be one of the app's, coordinates must be inside Rwanda. Answers are cached by page content, so a page that has not changed is never paid for twice. If a site's `robots.txt` says `ai-input=no`, its pages are never sent to the AI.
4. **Validate.** Past events are dropped (an event with an end date counts as past only after it ends), duplicates (same title, day and venue) are merged, and each listing runs through the same rules as the app's own check (`web/src/lib/check.ts`, copied into `src/check.js`, including "an event can run for up to 60 days"). Addresses without coordinates are looked up on OpenStreetMap Nominatim (1 request per second, cached).
5. **Images.** The scraper always uses the source page's own image: the JSON-LD image, the image the AI picked from the page, or, for a page about one listing, the page's main share image (`og:image`). It attaches the credit automatically: `photo_credit = {author, sourceUrl, license: "Used with credit; ask us to remove"}`, where `author` is the photographer or organisation the page names (JSON-LD image credit, or text such as "Photo: ..."), otherwise the site name. Each source has `images_allowed` (default on). An admin switches it off if an owner asks us to remove their photos; that source's listings then have no image. No stock or made-up images, ever.
   **Photo finder** (`src/photos.js`, Tobi 27 Dec 2026). An event with no image from its source (say every RCB calendar entry) is looked up on the event's own page before it lands in Needs a photo: the https page its source links to for it, then its booking link. Never a competitor (`"competitor": true` in `sources.json`), never a configured source's own site (the scraper already read those under their own image rules, which also keeps a source with images switched off out), never social media, search engines, stock photo sites, news sites, event aggregators, link shorteners, or tag/category/search archive pages. The page is fetched through the same polite fetcher (robots.txt, User-Agent, delay, cache); a page or image that robots.txt disallows or that answers 4xx/5xx is skipped. It takes `og:image`, then `twitter:image`, then the JSON-LD Event image, and uses the first that passes: https, an image content type, at least 600 x 300 pixels (read from the file header, `src/imagesize.js`, only the first bytes are downloaded), not a thin banner, not SVG, not transparent (PNG/WebP with alpha), no logo/icon/favicon/placeholder words in its path or alt text, not made by a script (`admin-ajax.php` video thumbnails), and not an image another listing already shows (one image found for two events goes to neither: it is most likely the site's general picture). The credit is `{author: the site's og:site_name or organiser, license: "Official event image, shown with credit; removed if the owner asks", licenseUrl: null, sourceUrl: the page}`. The listing then goes through the normal decision, so it is live only if everything else passes; month-only dates and copied descriptions still hold it for review. `--no-photos` switches the finder off for a run.
   **Backfill** (`src/backfill.js`). With `--push` and in the worker, after the sync, events already stored as `needs_photo` get the finder again: at most 20 a run, each at most once every 24 hours, upcoming only. When it was tried and what it found is kept in `check_result.photoSearch` (no migration). Found: image and credit are set, the AI moderator checks it with the new image, and it becomes `live` only if no other reason is open and auto-live is on, otherwise `pending_review`. Not found: only `check_result.photoSearch` changes. The run summary says `photos found N (... on new listings, ... of ... waiting ones tried), still need a photo M`; the run log lists every photo found (event, image, page) and why each other one was not.
   **Photo search** (`src/photosearch.js`, `src/brave.js`, optional, Tobi 27 Dec 2026). Many events (say every RCB calendar entry) have no link to the event's own site, so the finder has no page to look at. When `BRAVE_SEARCH_API_KEY` is set, the backfill searches the web for the ones it still has no photo for; without the key the step is off and nothing is logged. It searches `"<title without the year>" <year> Kigali`, then `<ACRONYM> <year> Kigali` if that found nothing, through the Brave Search API, and uses only the top 5 result addresses. It drops every result the finder would never use (competitors, configured sources' own sites, social, search, stock, news, aggregators, shorteners, tag/search pages, http) plus encyclopedias, forums, document hosts, travel sites and PDFs, tries domains named after the event's acronym or title words first, and looks at no more than 3 pages per search. A page counts only if it names the event (its acronym in capitals, or most of the title's telling words) **and** the event's year, in its title, `og:title`, `og:description` or text. Then the finder's usual checks run on it (robots.txt, https, og:image / twitter:image / JSON-LD, size, no logos, no transparent or script images, not already used), and the photo is credited like the finder's: `{author: the site's og:site_name or organiser, sourceUrl: that page}`. The run log says `... via web search`, and `check_result.photoSearch` gets `webAt` (and `via: "web search"` when found).
   Brave's results are used once, in memory, to find the organiser's page; they are never stored, logged or shown (Brave's API terms forbid storing results beyond transient use). What is kept is the page we fetched ourselves and took the photo from, and counts. A stored "no photo" reason holds no search result address.
   **Budget:** at most 10 searches a run, 300 a calendar month (counted in `.cache/web-search-usage.json`; deleting that file resets the count), and each listing at most once every 7 days. With the 17 RCB events waiting, that is at most about 150 searches a month (17 x 2 searches x about 4.3 weeks); the hard cap is 300. Brave's Search plan costs $5 per 1,000 requests and comes with $5 of free credits every month (about 1,000 searches), so the cap stays well inside it (Brave's plans page, read 27 Dec 2026: https://api-dashboard.search.brave.com/app/plans). A rejected key, a missing plan or HTTP 429 stops the search for the rest of the run, with one line in the run log; the key itself is never logged.
6. **AI moderation.** Each new listing is checked by the AI before it is stored (`src/moderate.js`, below).
7. **Output.** Always `out/listings-YYYY-MM-DD.json`. With `--push` (and in the worker), rows are written to the Supabase table `listings`.

Prices are only filled in when the page gives them in RWF. A price in dollars is left empty with a note such as "Price on source: USD 25.00", so nobody publishes a converted guess.

## What happens to a new listing

Decided in `src/decide.js` (Tobi, 10 Dec 2026). The review queue holds only listings the AI moderator flags, or that fail one of the app's rules a person can fix.

| Outcome | When | Stored as |
|---|---|---|
| **Dropped** | a past event (by its date, or by the AI's best guess of it); the source says cancelled or postponed; a duplicate of a listing already in Supabase (same normalised title, Kigali day and place; or, for events, the same event under another title: a shared acronym or most of the telling words, on the same day, inside the other's dates, or in the same month when only the month is known) or in the same run; no usable title (blank, a placeholder like "Unknown", or no title confidence); an event with no readable date | not stored; logged with the reason in the run log |
| **Already listed** | a place with the same page as a scraped row, or the same title (ignoring case, punctuation and "the") as any place, say the admin's `p-kgm` | not inserted. A scraped row gets the usual date/price update; any other row is left untouched (counted as unchanged) |
| **Needs a photo** | the page has no image for it at all, or its source has images switched off | `status = 'needs_photo'`; admins add a photo in their own list. Any moderator flags are kept in `check_result` |
| **Review** | the AI was not sure (medium or low) of the title, (events) the date, (events and places) the place, or (items) the price; or the AI moderator flags it (or was unsure, or the check failed); or the app's check fails on something fixable; or the description is copied from the source rather than written by the AI. Items need no place: shops often deliver nationwide | `status = 'pending_review'`, every reason in `check_result.flags` (shown on the admin Review page) and `check_result.fixes`, for example "Check the place: the AI wasn't sure (low). The page may list several venues." or "AI moderator: The image is a sponsor logo, not the race." |
| **Live** | everything else: the app's check passes and the AI moderator says ok with confidence | `status = 'live'`. With **auto-live off** in the admin settings, these go to `pending_review` with the reason "Auto-live is off in the scraper settings." |

Confidence: structured data counts as high; the AI rates its own answers. Anything below high on a field that matters goes to Review with the AI's best guess, never straight to live.

**The AI moderator** (`src/moderate.js`) sees the title, description, category, type, start and end, place, price, image URL with its file name and alt text, and the source page, and answers `{verdict: "ok" | "flag", reasons, confidence}`. It flags: scam or fraud signs; adult, violent or hateful content; wrong or misleading information; a category that does not fit; unclear or contradictory dates; an image that does not plausibly show the listing (judged from the file name, alt text and page); anything that looks fake. Missing details alone (no price yet, no start time) are not a reason to flag. If the call fails, the listing is treated as flagged, never as ok. Answers are cached like the page extraction, so an unchanged listing is never checked twice.

**Updates.** When a later run finds the same page again (a row with `source = 'scraped'` and the same `source_url` and title), it updates that row instead of adding a new one: a changed start, end (`ends_at`) or price is written, and a cancellation or postponement sets `status = 'removed'` with the reason. Rows created by admins or operators are never changed, and rows already taken down stay down.

## Admin control (migration 0006)

`supabase/migrations/0006_scraper_control.sql` adds three tables. Only admins can read or change them through the API; the worker uses the service role key.

- `scrape_sources`: one row per page (`id`, `name`, `url`, `kind` event/place/item/mixed, `enabled`, `images_allowed`, `follow_links`, `notes`). Seeded from `sources.json`, keeping each source's on/off state and notes. A re-run never overwrites admin edits.
- `scrape_settings`: one row: `interval_hours` (1 to 168, default 6), `auto_live` (default on), `provider` (`xai` or `anthropic`), `model` (default `grok-4.3`), `paused` (stops the schedule; runs started by hand still run).
- `scrape_runs`: the queue and history. An admin inserts `{trigger: 'manual', source_id: <id or null for all enabled>}` (status `queued`; `requested_by` is filled in by the database, so do not send it). Only one manual run can be queued at a time. An admin can cancel a run only while it is still queued. The worker marks it `running`, then `ok` or `failed` with `pages`, `found`, `live`, `pending`, `updated`, `failed_sources`, a one-line `summary`, `error` and a trimmed `log` (up to 200 lines: per-source results, warnings, every dropped listing with its reason, every new listing's outcome).

It also adds `needs_photo` to the allowed `listings.status` values. Operators cannot set that status.

Without `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, `npm run scrape` falls back to `sources.json` and the environment (`SCRAPER_PROVIDER`, `SCRAPER_MODEL`). With them set, sources and settings come from these tables. The table has no follow pattern, so `follow_links` uses the pattern of the source with the same id in `sources.json`, or for a new source, links on the same site under the source page's path.

## The worker (`npm run scrape:watch`)

A long-running process. Every 60 seconds it:

1. runs the oldest queued manual run (one source, or all enabled sources), if there is one;
2. otherwise starts a scheduled run when `interval_hours` have passed since the last scheduled run, unless the schedule is paused.

Each run reads the settings fresh, so a change in the admin panel (provider, model, auto-live, sources) applies to the next run. Runs never overlap: the worker holds the lock file `.cache/scrape.lock` during a run, and a manual `npm run scrape` takes the same lock. A failing source is recorded and the rest of the run carries on; a failing run is marked `failed` with the error and the worker keeps polling. A run cut short by a restart is marked `failed` when the worker starts again. One summary line per run goes to stdout (the journal on the server) and to `logs/runs.jsonl` (gitignored).

## Steps for Tobi

You need Node 20.6 or newer (`node -v`).

```
cd C:\Users\oluwa\Epiphany_New\scraper
npm install
npm test
```

**Try it without AI (free):** `npm run scrape -- --dry-run`

**Full run with Grok.** Create an API key at console.x.ai (API Keys) and set it in the terminal for this session only. Do not paste it into any file in the repo.

PowerShell:
```
$env:XAI_API_KEY = "paste-your-key-here"
npm run scrape
```

| Command | What it does |
|---|---|
| `npm run scrape -- --source tour-du-rwanda` | One source (repeat `--source` for more) |
| `npm run scrape -- --dry-run` | No AI calls; structured data only |
| `npm run scrape -- --push` | Also write to Supabase (needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`) |
| `npm run scrape:watch` | The worker (needs Supabase and migration 0006) |
| `npm run scrape -- --fresh` | Ignore the page cache |
| `npm run scrape -- --no-geocode` | Skip the OpenStreetMap lookups |
| `npm run scrape -- --no-photos` | Don't look for official event photos (finder, backfill and photo search) |
| `node --env-file=.env src/try-photo-search.js "<title>" 2027-08-15` | Try the photo search for one event (needs `BRAVE_SEARCH_API_KEY`; at most 2 searches; writes nothing to Supabase) |
| `npm run scrape -- --model grok-4.20-0309-non-reasoning` | Another model for this run (otherwise the admin setting) |

You can keep the values in a `.env` file next to this README (copy `.env.example`; `.env` is gitignored) and run `node --env-file=.env src/cli.js`.

**Before the worker can run:** apply migrations 0005 and 0006 in the Supabase SQL editor (in that order; both are safe to run again), then put the keys on the server (below). The admin panel's scraper page needs 0006 too.

**The admin "Scraper import"** in the web app still publishes everything that passes its check straight to live and does not apply the rules above. Prefer the worker or `--push`.

## What it costs

Prices from xAI's models page, https://docs.grok.com/docs/models (docs.x.ai/docs/models now redirects there), read 10 Dec 2026: **grok-4.3** costs **$1.25 per million input tokens, $0.20 cached input, $2.50 per million output tokens** (prompts under 200k tokens). It runs at reasoning effort "low", and reasoning tokens are billed (counted here at the output price). Check the price in the xAI console before relying on it.

- **Reading pages:** on the dry run of 10 Dec 2026, 8 pages would go to the AI, about 15,000 input tokens: about $0.03 to $0.06 per run when every page is new.
- **Moderation:** one short call per *new* listing (about 1,000 tokens in, a few hundred out): about $0.002 per listing with grok-4.3. Listings already in Supabase are not checked again.
- Every 6 hours for 30 days: at most about $7 for pages plus a few cents per hundred new listings; usually far less, because unchanged pages and listings come from the cache. `claude-haiku-5-5` ($0.10 / $0.50 per million) is about a tenth of that.

The per-run line shows the actual tokens and an estimate in dollars. Nominatim and the sites themselves are free; `--dry-run` costs nothing.

## Sources

`sources.json` lists each source with a `note` (why it is on or off) and an `imagesNote`; it seeds `scrape_sources`. `enabled: false` means do not scrape it: its terms forbid it (Eventbrite), it is a competitor (Ticqet), it shows nothing without JavaScript (BK Arena, Visit Rwanda events), it blocks bots (Goethe-Institut), it is not what it looks like (kcc.rw is not the official Kigali Convention Centre site), or the maker has not agreed to be listed yet (Azizi Life shop, Question Coffee). Images are on for every source except Eventbrite, whose terms forbid extracting its content. Before enabling a new source, read its terms and `robots.txt`, and prefer the organiser's or maker's own site over aggregators. Resale marketplaces (RwandaMart, Tuma 250, Murukali) are recorded as competitors, switched off (Tobi, 26 Dec 2026).

**JSON feeds.** A source with `reader` in `sources.json` is a JSON feed, not a page: the feed at `feed` is fetched once per run with the same robots.txt check, delay, cache and User-Agent, read without the AI, and the table row with the same id picks up `reader` and `feed` (like follow patterns). The only one is `rcb-events` (`src/rcb.js`, approved by Tobi 26 Dec 2026): the data behind Rwanda Convention Bureau's calendar, `https://rcb.rw/api/cms/events`. Past entries are counted, not listed. Each listing is credited to Rwanda Convention Bureau and links to the event's own https page when RCB gives one that plainly belongs to the event (its acronym, initials or a telling word in the address), otherwise to `https://rcb.rw/events`. The calendar stores an event known only by its month as the 1st; unless the text confirms the 1st, the listing is held with "Check the date: the source gives only the month ..." and is not past until that month ends. The feed has no images, so these go to Needs a photo; descriptions are RCB's text and marked as copied. Calendar listings are synced after every other source and only update rows they stored themselves, so the organiser's own listing of the same event always wins.

## Run it on the server (when Tobi approves)

Nothing has been set up on `ubuntu@3.84.196.241`. The files are ready in `deploy/`. The worker runs as one long-running systemd service that restarts on failure.

1. Copy the `scraper` folder to `/home/ubuntu/epiphany/scraper` (or change the paths in `deploy/epiphany-scraper.service`), then:
   ```
   cd /home/ubuntu/epiphany/scraper && npm ci && npm test
   mkdir -p .cache out logs
   ```
2. Check that Node is at `/usr/bin/node` and is version 20.6 or newer (`which node; node -v`). If it lives elsewhere (for example under nvm), change `ExecStart` in the service file.
3. Keys, readable by root only:
   ```
   sudo cp deploy/epiphany-scraper.env.example /etc/epiphany-scraper.env
   sudo nano /etc/epiphany-scraper.env          # fill in XAI_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
   sudo chown root:root /etc/epiphany-scraper.env && sudo chmod 600 /etc/epiphany-scraper.env
   ```
   Add `ANTHROPIC_API_KEY` too if admins may switch the provider to Claude. For the optional photo search, add `BRAVE_SEARCH_API_KEY=<key>` to the same file (leave it out or empty to keep it off), then `sudo systemctl restart epiphany-scraper` so the service reads it.
4. If an earlier version was installed with a timer, remove it first:
   ```
   sudo systemctl disable --now epiphany-scraper.timer; sudo rm -f /etc/systemd/system/epiphany-scraper.timer
   ```
5. Install and start the worker:
   ```
   sudo cp deploy/epiphany-scraper.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now epiphany-scraper.service
   journalctl -u epiphany-scraper -f
   ```
   The first poll starts a scheduled run straight away (there is none yet), then one every `interval_hours`.

To stop it: `sudo systemctl disable --now epiphany-scraper.service`. To pause only the schedule, use the admin panel.

## Files

- `src/cli.js`: command line; `src/run.js`: one run, its counts and log; `src/watch.js` (the worker), `src/lock.js` (no-overlap lock).
- `src/control.js`: the `scrape_*` tables, settings and sources (Supabase or `sources.json`).
- `src/pipeline.js`: sources to checked listings, images and credits.
- `src/decide.js`: drop, needs photo, review or live. `src/moderate.js`: the AI moderator.
- `src/providers/`: `xai.js` (Grok, Responses API with plain fetch), `anthropic.js` (Claude SDK), `index.js` (choice, defaults, prices).
- `src/ai.js`: the extraction prompt, output format and answer cache.
- `src/fetcher.js`, `src/robots.js`: polite fetching and robots.txt.
- `src/html.js`, `src/jsonld.js`, `src/categorize.js`, `src/dates.js`: reading pages and structured data.
- `src/check.js`, `src/constants.js`: copies of the app's check and categories. Update them when `web/src/lib/check.ts` or `constants.ts` change.
- `src/validate.js`, `src/geocode.js`: past events, duplicates, map pins.
- `src/rcb.js`: the Rwanda Convention Bureau calendar feed (JSON) to listings.
- `src/photos.js`, `src/imagesize.js`, `src/backfill.js`: the photo finder, image size from the file header, and the Needs a photo backfill.
- `src/photosearch.js`, `src/brave.js`, `src/try-photo-search.js`: the optional web photo search, the Brave Search API client, and a one-event try.
- `src/output.js`: the JSON file and the Supabase sync (columns match migrations 0001, 0004 and 0005).
- `deploy/`: systemd service and server env example.
- `test/`: `npm test` (Node's built-in test runner, no network, no API calls).

Map data from OpenStreetMap contributors, ODbL.
