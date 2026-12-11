// Polite fetcher: robots.txt, one request every 2 s per host (or the site's
// Crawl-delay if longer), generic User-Agent, and an on-disk HTML cache.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseRobots } from "./robots.js";
import { USER_AGENT } from "./constants.js";

export class Fetcher {
  constructor({
    cacheDir,
    fetchImpl = fetch,
    now = Date.now,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    minIntervalMs = 2000,
    maxAgeMs = 12 * 3600e3,
    useCache = true,
    timeoutMs = 30000,
  }) {
    Object.assign(this, { cacheDir, fetchImpl, now, sleep, minIntervalMs, maxAgeMs, useCache, timeoutMs });
    this.lastHit = new Map();
    this.robots = new Map();
    mkdirSync(cacheDir, { recursive: true });
  }

  async #wait(host, delayMs) {
    const last = this.lastHit.get(host);
    if (last != null) {
      const due = last + delayMs - this.now();
      if (due > 0) await this.sleep(due);
    }
    this.lastHit.set(host, this.now());
  }

  async #raw(url, delayMs) {
    const host = new URL(url).host;
    await this.#wait(host, delayMs);
    const res = await this.fetchImpl(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return { status: res.status, url: res.url || url, body: await res.text() };
  }

  async robotsFor(url) {
    const origin = new URL(url).origin;
    if (!this.robots.has(origin)) {
      let txt = "";
      try {
        const r = await this.#raw(origin + "/robots.txt", this.minIntervalMs);
        if (r.status >= 200 && r.status < 300) txt = r.body;
        // 4xx: no rules. 5xx: be careful and treat the site as off limits.
        else if (r.status >= 500) txt = "User-agent: *\nDisallow: /";
      } catch {
        txt = "User-agent: *\nDisallow: /";
      }
      this.robots.set(origin, parseRobots(txt, USER_AGENT));
    }
    return this.robots.get(origin);
  }

  #cachePaths(url) {
    const k = createHash("sha1").update(url).digest("hex");
    return { body: join(this.cacheDir, k + ".html"), meta: join(this.cacheDir, k + ".json") };
  }

  /** @returns {{status:number,url:string,body:string,fromCache?:boolean,blocked?:boolean,aiInputAllowed:boolean}} */
  async get(url) {
    const robots = await this.robotsFor(url);
    const u = new URL(url);
    if (!robots.isAllowed(u.pathname + u.search)) return { status: 0, url, body: "", blocked: true, aiInputAllowed: false };
    const delay = Math.max(this.minIntervalMs, (robots.crawlDelaySec || 0) * 1000);
    const p = this.#cachePaths(url);
    if (this.useCache && existsSync(p.meta)) {
      const meta = JSON.parse(readFileSync(p.meta, "utf8"));
      if (this.now() - meta.fetchedAt < this.maxAgeMs) {
        return { status: meta.status, url: meta.finalUrl, body: readFileSync(p.body, "utf8"), fromCache: true, aiInputAllowed: robots.aiInputAllowed };
      }
    }
    const r = await this.#raw(url, delay);
    writeFileSync(p.body, r.body);
    writeFileSync(p.meta, JSON.stringify({ url, finalUrl: r.url, status: r.status, fetchedAt: this.now() }));
    return { ...r, fromCache: false, aiInputAllowed: robots.aiInputAllowed };
  }
}
