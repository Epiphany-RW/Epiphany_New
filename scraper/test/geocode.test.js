import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Geocoder } from "../src/geocode.js";

function make(results) {
  let clock = 0;
  const calls = [];
  const g = new Geocoder({
    cacheFile: join(mkdtempSync(join(tmpdir(), "geo-")), "geocode.json"),
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    fetchImpl: async (url, opts) => {
      calls.push({ url: String(url), at: clock, ua: opts.headers["User-Agent"] });
      return new Response(JSON.stringify(results), { status: 200 });
    },
  });
  return { g, calls };
}

test("returns coordinates inside Rwanda and restricts the search to Rwanda", async () => {
  const { g, calls } = make([{ lat: "-1.9441", lon: "30.0619", display_name: "Kigali" }]);
  const p = await g.geocode("KG 7 Ave, Kigali");
  assert.deepEqual(p, { lat: -1.9441, lng: 30.0619 });
  assert.match(calls[0].url, /countrycodes=rw/);
  assert.equal(calls[0].ua, "EpiphanyBot/0.1");
});

test("rejects a result outside Rwanda", async () => {
  const { g } = make([{ lat: "51.5", lon: "-0.12" }]);
  assert.equal(await g.geocode("Somewhere"), null);
});

test("caches answers and keeps 1 request per second", async () => {
  const { g, calls } = make([{ lat: "-1.95", lon: "30.06" }]);
  await g.geocode("A street");
  await g.geocode("A street");
  await g.geocode("B street");
  assert.equal(calls.length, 2);
  assert.ok(calls[1].at - calls[0].at >= 1000);
});
