/**
 * Which listings a homepage section shows. Only live listings ever appear:
 * picked ids that aren't live (taken down, waiting, deleted) are skipped, and
 * so are events that have ended.
 */
import { isPastEvent } from "./store-core";
import { km } from "./format";
import type { GeoPoint, HomeSection, Listing } from "./types";

const created = (l: Listing) => +new Date(l.createdAt ?? 0);
const newestFirst = (a: Listing, b: Listing) => created(b) - created(a);

/**
 * soonest: events by start; places and items keep the default order, nearest
 * first when the visitor shared their location (the home page's original
 * behaviour). With no type set, events come first.
 */
function soonest(list: Listing[], pos: GeoPoint | null): Listing[] {
  const dist = (l: Listing) => (pos && l.location?.lat != null && l.location.lng != null ? km(pos, { lat: l.location.lat, lng: l.location.lng }) : Infinity);
  const events = list.filter((l) => l.type === "event").sort((a, b) => +new Date(a.date || 0) - +new Date(b.date || 0));
  const rest = list.filter((l) => l.type !== "event");
  if (pos) rest.sort((a, b) => dist(a) - dist(b));
  return [...events, ...rest];
}

export function sectionListings(s: HomeSection, live: Listing[], popularity: Record<string, number>, pos: GeoPoint | null, now = Date.now()): Listing[] {
  const ok = live.filter((l) => l.status === "live" && !isPastEvent(l, now));
  if (s.mode === "pick") {
    const byId = new Map(ok.map((l) => [l.id, l]));
    return s.listingIds.map((id) => byId.get(id)).filter((l): l is Listing => !!l);
  }
  const pool = ok.filter((l) => (!s.autoType || l.type === s.autoType) && (!s.autoCategory || l.category === s.autoCategory));
  let sorted: Listing[];
  if (s.autoSort === "newest") sorted = [...pool].sort(newestFirst);
  else if (s.autoSort === "popular") {
    // Most viewed in the last 30 days; ties (and no data at all) fall back to newest.
    const v = (l: Listing) => popularity[l.id] ?? 0;
    sorted = [...pool].sort((a, b) => v(b) - v(a) || newestFirst(a, b));
  } else sorted = soonest(pool, pos);
  return sorted.slice(0, s.maxItems);
}

/** "See all" for an automatic section: Explore with the same filter. Null for hand-picked sections. */
export function sectionSeeAll(s: HomeSection): { to: string; label: string } | null {
  if (s.mode !== "auto") return null;
  if (!s.autoType) return { to: "/explore", label: "See all" };
  const noun = { event: "events", place: "places", item: "items" }[s.autoType];
  const q = new URLSearchParams({ type: s.autoType });
  if (s.autoCategory) q.set("cat", s.autoCategory);
  return { to: `/explore?${q}`, label: `See all ${noun}` };
}
