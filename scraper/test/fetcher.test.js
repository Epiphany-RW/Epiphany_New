import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Fetcher } from "../src/fetcher.js";

function fakeWorld(pages) {
  let clock = 0;
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, at: clock, ua: opts.headers["User-Agent"] });
    const body = pages[url];
    if (body == null) return new Response("nope", { status: 404 });
    return new Response(body, { status: 200, headers: { "content-type": "text/html" } });
  };
  return {
    calls,
    opts: {
      fetchImpl,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      cacheDir: mkdtempSync(join(tmpdir(), "scr-")),
    },
  };
}

test("sends the generic UA and waits 2 seconds between requests to one host", async () => {
  const w = fakeWorld({ "https://a.rw/robots.txt": "", "https://a.rw/1": "one", "https://a.rw/2": "two" });
  const f = new Fetcher(w.opts);
  await f.get("https://a.rw/1");
  await f.get("https://a.rw/2");
  assert.equal(w.calls.length, 3);
  assert.ok(w.calls.every((c) => c.ua === "EpiphanyBot/0.1"));
  for (let i = 1; i < w.calls.length; i++) assert.ok(w.calls[i].at - w.calls[i - 1].at >= 2000);
});

test("refuses paths that robots.txt disallows, without fetching them", async () => {
  const w = fakeWorld({ "https://b.rw/robots.txt": "User-agent: *\nDisallow: /private/", "https://b.rw/private/x": "secret" });
  const f = new Fetcher(w.opts);
  const r = await f.get("https://b.rw/private/x");
  assert.equal(r.blocked, true);
  assert.ok(!w.calls.some((c) => c.url.endsWith("/private/x")));
});

test("honours a longer crawl-delay", async () => {
  const w = fakeWorld({ "https://c.rw/robots.txt": "User-agent: *\nCrawl-delay: 10", "https://c.rw/1": "1", "https://c.rw/2": "2" });
  const f = new Fetcher(w.opts);
  await f.get("https://c.rw/1");
  await f.get("https://c.rw/2");
  assert.ok(w.calls[2].at - w.calls[1].at >= 10000);
});

test("serves a second read from the cache", async () => {
  const w = fakeWorld({ "https://d.rw/robots.txt": "", "https://d.rw/1": "body" });
  const f = new Fetcher(w.opts);
  await f.get("https://d.rw/1");
  const f2 = new Fetcher(w.opts);
  const r = await f2.get("https://d.rw/1");
  assert.equal(r.body, "body");
  assert.equal(r.fromCache, true);
  assert.equal(w.calls.filter((c) => c.url === "https://d.rw/1").length, 1);
});
