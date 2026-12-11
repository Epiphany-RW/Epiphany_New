// OpenStreetMap Nominatim, within its usage policy: 1 request per second,
// identifying User-Agent, results cached on disk. Only results inside Rwanda count.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { USER_AGENT, RWANDA_BBOX } from "./constants.js";

const inRwanda = (lat, lng) =>
  lat >= RWANDA_BBOX.minLat && lat <= RWANDA_BBOX.maxLat && lng >= RWANDA_BBOX.minLng && lng <= RWANDA_BBOX.maxLng;

export class Geocoder {
  constructor({ cacheFile, fetchImpl = fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    Object.assign(this, { cacheFile, fetchImpl, now, sleep });
    this.last = null;
    mkdirSync(dirname(cacheFile), { recursive: true });
    this.cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : {};
  }

  /** @returns {Promise<{lat:number,lng:number}|null>} */
  async geocode(address) {
    const q = String(address || "").trim();
    if (!q) return null;
    const key = q.toLowerCase();
    if (key in this.cache) return this.cache[key];
    if (this.last != null) {
      const due = this.last + 1000 - this.now();
      if (due > 0) await this.sleep(due);
    }
    this.last = this.now();
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({ q, format: "jsonv2", countrycodes: "rw", limit: "1" }).toString();
    let result = null;
    try {
      const res = await this.fetchImpl(url, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" } });
      if (res.ok) {
        const [hit] = await res.json();
        if (hit) {
          const lat = Number(hit.lat), lng = Number(hit.lon);
          if (Number.isFinite(lat) && Number.isFinite(lng) && inRwanda(lat, lng)) result = { lat, lng };
        }
      } else return null; // do not cache errors
    } catch {
      return null;
    }
    this.cache[key] = result;
    writeFileSync(this.cacheFile, JSON.stringify(this.cache, null, 1));
    return result;
  }
}
