// Brave Search API, web search (Tobi, 27 Dec 2026): used only by the photo search step (src/photosearch.js)
// to find the organiser's own page for an event. Only the result URLs are read; titles and snippets are
// ignored. Results are used once, in memory, and never stored, logged or shown (Brave's API terms,
// https://api-dashboard.search.brave.com/terms-of-service, 3(b)(i): no storing or caching of Search
// Results other than transient storage).
//
// The key comes from BRAVE_SEARCH_API_KEY. No key: no provider, the step is off. The key is sent only in
// the X-Subscription-Token header and never appears in an error message or log line.

export const BRAVE_URL = "https://api.search.brave.com/res/v1/web/search";
/** Pause between two searches; well under the plan's rate limit. */
const GAP_MS = 1100;

/** An error that means: stop searching for the rest of this run (bad key, no plan, quota or rate limit). */
const stop = (message) => Object.assign(new Error(message), { stop: true });

/**
 * @param {{apiKey:string, fetchImpl?:Function, timeoutMs?:number, sleep?:(ms:number)=>Promise<void>, now?:()=>number}} opts
 * @returns {{name:string, search(q:string, opts?:{count?:number}):Promise<string[]>}|null}
 */
export function braveSearch({ apiKey, fetchImpl = fetch, timeoutMs = 20000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  const key = String(apiKey || "").trim();
  if (!key) return null;
  let last = null;
  return {
    name: "Brave Search",
    async search(q, { count = 5 } = {}) {
      if (last != null && now() - last < GAP_MS) await sleep(GAP_MS - (now() - last));
      last = now();
      const u = new URL(BRAVE_URL);
      u.searchParams.set("q", String(q).slice(0, 400));
      u.searchParams.set("count", String(Math.min(20, Math.max(1, count))));
      u.searchParams.set("result_filter", "web");
      u.searchParams.set("safesearch", "strict");
      u.searchParams.set("spellcheck", "false");
      u.searchParams.set("text_decorations", "false");
      u.searchParams.set("extra_snippets", "false");
      let res;
      try {
        res = await fetchImpl(u.toString(), {
          headers: { Accept: "application/json", "X-Subscription-Token": key },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        throw new Error(`Brave Search could not be reached (${e.name === "TimeoutError" ? "timed out" : e.message})`);
      }
      if (res.status === 401 || res.status === 403 || res.status === 422) throw stop(`Brave Search rejected the API key (HTTP ${res.status}). Check BRAVE_SEARCH_API_KEY.`);
      if (res.status === 404) throw stop("Brave Search has no plan for this key (HTTP 404). Check the subscription in the Brave Search API dashboard.");
      if (res.status === 429) throw stop("Brave Search says the rate limit or the monthly quota is reached (HTTP 429).");
      if (!res.ok) throw new Error(`Brave Search answered HTTP ${res.status}`);
      let json;
      try { json = await res.json(); } catch { throw new Error("Brave Search sent an answer that is not JSON"); }
      return (json?.web?.results || []).map((r) => r?.url).filter((x) => typeof x === "string" && x.length <= 2048);
    },
  };
}

/** The provider when BRAVE_SEARCH_API_KEY is set, otherwise null (feature off, nothing logged). */
export function searchProviderFromEnv(env = process.env, opts = {}) {
  return braveSearch({ apiKey: env.BRAVE_SEARCH_API_KEY, ...opts });
}
