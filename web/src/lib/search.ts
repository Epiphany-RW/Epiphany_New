/**
 * Listing search, shared by the search box, the results page and Explore.
 *
 * Works the way people expect from a web search:
 * - Accents, capitals, plurals and small words ("in", "the") don't matter.
 * - Everyday words find what they mean: "concert" finds music events, "hiking"
 *   finds parks and trails, "food" finds markets and cafés (see CONCEPTS).
 * - Dates are understood: "this weekend", "tomorrow", "next month", "march".
 *   "events" or "places" in the search keeps to that kind.
 * - Spelling mistakes are fixed from the words the listings really use
 *   ("musuem" -> "museum"), and the page says so, like "Showing results for".
 * - Listings that match every word come first, best first (the name counts
 *   most). Listings that match only some words, or that are like the best
 *   ones, are offered as related.
 */
import { TYPES } from "./constants";
import { eventEndMs, kigaliIso, kigaliParts, todayKigali } from "./format";
import type { Listing, ListingType } from "./types";

/** Lower case, no accents or apostrophes, punctuation to spaces. */
export function normalise(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Words that carry no meaning in a search ("things to do in Kigali" is about Kigali). */
const SMALL_WORDS = new Set([
  "a", "an", "and", "any", "around", "at", "best", "by", "can", "do", "find", "for", "from", "go", "going", "good", "i", "im",
  "in", "is", "me", "my", "near", "nearby", "next", "of", "on", "or", "our", "see", "show", "some", "the", "thing", "things",
  "this", "to", "top", "us", "visit", "want", "we", "what", "whats", "where", "with",
]);
/** Words that don't have to match: nearly everything on Epiphany is in Rwanda. */
const SOFT_WORDS = new Set(["rwanda", "rwandan"]);

/** Phrases read as one idea before the words are split. */
const PHRASES: [RegExp, string][] = [
  [/ whats on | what s on | going on | happening /g, " events "],
  [/ live music | live show /g, " concert "],
  [/ night out | night life /g, " nightlife "],
  [/ day trips? | weekend trips? | getaways? | out of kigali /g, " daytrip "],
  [/ for sale | to buy /g, " shop "],
  [/ near me /g, " "],
  [/ places? to (?:go|see|visit|eat) /g, " places "],
  [/ big five | big 5 | game drives? /g, " safari "],
];

/** Towns people still call by their old name, and spellings that differ. Both ways. */
const SAME: string[][] = [
  ["huye", "butare"],
  ["rubavu", "gisenyi"],
  ["musanze", "ruhengeri"],
  ["karongi", "kibuye"],
  ["rusizi", "cyangugu"],
  ["muhanga", "gitarama"],
  ["center", "centre"],
  ["theater", "theatre"],
];

/**
 * Everyday words and what they should find. A search word that is one of
 * `words` also matches any of `terms` (a little lower than the word itself)
 * and any listing in one of `cats`.
 */
interface Concept {
  words: string[];
  terms: string[];
  cats?: string[];
  /** Every shop item counts as this. */
  items?: boolean;
}
const CONCEPTS: Concept[] = [
  { words: ["concert", "gig", "perform", "performance", "singer", "rapper", "band"], terms: ["concert", "music", "arena", "singer", "rapper", "musician", "festival"], cats: ["Music"] },
  { words: ["music", "song", "songs"], terms: ["music", "concert", "singer", "rapper", "musician", "festival"], cats: ["Music"] },
  { words: ["nightlife", "party", "parties", "club", "clubs", "clubbing", "bar", "bars", "dj"], terms: ["nightlife", "club", "bar", "party", "dj", "concert"], cats: ["Nightlife", "Music"] },
  { words: ["dance", "dancing", "intore", "drum", "drums", "drumming"], terms: ["dance", "dancing", "dancers", "intore", "drum", "drumming", "performance", "festival"], cats: ["Arts & culture"] },
  { words: ["culture", "cultural", "tradition", "traditional", "heritage"], terms: ["culture", "cultural", "tradition", "traditional", "heritage", "dance", "museum", "palace", "royal"], cats: ["Arts & culture", "Museums & galleries"] },
  { words: ["art", "arts", "artist", "artists", "gallery", "galleries", "painting", "paintings", "exhibition"], terms: ["art", "arts", "artist", "gallery", "painting", "exhibition", "sculpture"], cats: ["Arts & culture", "Museums & galleries", "Crafts & art"] },
  { words: ["theatre", "theater", "drama", "play", "plays", "film", "films", "cinema", "movie", "movies"], terms: ["theatre", "drama", "film", "cinema", "festival", "performance"], cats: ["Arts & culture"] },
  { words: ["history", "historic", "historical"], terms: ["history", "historic", "museum", "memorial", "heritage", "colonial", "king", "palace", "royal"], cats: ["History & memorials", "Museums & galleries"] },
  { words: ["hike", "hiking", "trek", "trekking", "trail", "trails", "climb", "climbing", "mountain", "mountains", "hill", "hills"], terms: ["hike", "hiking", "trek", "trekking", "trail", "climb", "mountain", "volcano", "summit"], cats: ["Nature & parks"] },
  { words: ["safari", "wildlife", "animal", "animals", "zoo"], terms: ["wildlife", "safari", "lion", "elephant", "giraffe", "zebra", "hippo", "rhino", "buffalo", "gorilla", "chimpanzee", "monkey", "animal"], cats: ["Nature & parks"] },
  { words: ["primate", "primates", "ape", "apes", "chimp", "chimps"], terms: ["gorilla", "chimpanzee", "monkey", "primate"] },
  { words: ["bird", "birding", "birdwatching", "birdlife"], terms: ["bird", "birding", "birdlife", "wetland"] },
  { words: ["nature", "outdoor", "outdoors", "park", "parks", "forest", "forests", "green", "eco"], terms: ["nature", "park", "forest", "lake", "trail", "wildlife", "wetland", "hike"], cats: ["Nature & parks"] },
  { words: ["lake", "lakes", "beach", "beaches", "swim", "swimming", "boat", "boats", "boating", "kayak", "kayaking", "canoe", "water"], terms: ["lake", "beach", "boat", "kayak", "canoe", "swim", "swimming", "island", "shore"] },
  { words: ["view", "views", "viewpoint", "sunset", "sunsets", "scenery", "scenic", "panorama"], terms: ["view", "views", "viewpoint", "sunset", "panoramic", "summit", "hill"] },
  { words: ["walk", "walking", "stroll", "tour", "tours", "guided"], terms: ["walk", "walking", "tour", "guided", "guide"] },
  { words: ["food", "foods", "eat", "eating", "restaurant", "restaurants", "dinner", "lunch", "breakfast", "brunch", "dining", "drink", "drinks"], terms: ["food", "restaurant", "cafe", "coffee", "eat", "dining", "produce", "fruit", "brochette", "drink"], cats: ["Restaurants & cafés", "Food & drink", "Food & coffee"] },
  { words: ["cafe", "cafes", "coffee", "tea"], terms: ["coffee", "cafe", "tea"], cats: ["Restaurants & cafés", "Food & coffee"] },
  { words: ["shop", "shops", "shopping", "buy", "buying", "souvenir", "souvenirs", "gift", "gifts", "store", "stores"], terms: ["market", "craft", "crafts", "shop", "souvenir", "basket", "fabric", "kitenge", "boutique"], cats: ["Markets"], items: true },
  { words: ["craft", "crafts", "handmade", "basket", "baskets", "weaving"], terms: ["craft", "crafts", "handmade", "basket", "weaving", "artisan"], cats: ["Crafts & art", "Markets"] },
  { words: ["fashion", "clothes", "clothing", "dress", "dresses", "kitenge", "shirt", "shirts"], terms: ["fashion", "clothes", "clothing", "kitenge", "fabric", "tailor", "designer"], cats: ["Fashion"] },
  { words: ["sport", "sports", "match", "game", "games", "tournament"], terms: ["sport", "sports", "race", "match", "tournament", "stadium", "championship"], cats: ["Sports"] },
  { words: ["run", "running", "runner", "runners", "jog", "jogging", "race", "races"], terms: ["marathon", "running", "runners", "race"] },
  { words: ["bike", "bikes", "biking", "cycle", "cycling", "cyclist", "cyclists", "bicycle"], terms: ["cycling", "bike", "cyclist", "peloton", "race", "classic"] },
  { words: ["football", "soccer"], terms: ["football", "soccer", "stadium", "match"] },
  { words: ["basketball"], terms: ["basketball", "arena"] },
  { words: ["conference", "conferences", "summit", "forum", "expo", "congress", "business", "networking", "startup", "startups", "tech", "technology", "innovation"], terms: ["conference", "summit", "forum", "exhibition", "delegates", "business", "tech", "fintech", "innovation"], cats: ["Business & tech"] },
  { words: ["kid", "kids", "child", "children", "family", "families"], terms: ["family", "children", "kids", "child"], cats: ["Family"] },
  { words: ["community", "volunteer", "volunteering", "charity"], terms: ["community", "volunteer", "charity"], cats: ["Community"] },
  { words: ["hotel", "hotels", "stay", "stays", "lodge", "lodges", "accommodation", "sleep", "guesthouse", "camping", "camp"], terms: ["hotel", "lodge", "stay", "guesthouse", "accommodation", "camp", "campsite"], cats: ["Hotels & stays"] },
  { words: ["daytrip", "excursion", "excursions"], terms: ["day trip", "hours from kigali"], cats: ["Day trips"] },
  { words: ["landmark", "landmarks", "sightseeing", "sights", "attraction", "attractions"], terms: ["landmark", "iconic", "famous"], cats: ["Landmarks", "Day trips", "Nature & parks", "Museums & galleries"] },
  { words: ["memorial", "memorials", "genocide", "remembrance", "kwibuka"], terms: ["memorial", "genocide", "remembrance", "kwibuka"], cats: ["History & memorials"] },
  { words: ["kcc"], terms: ["convention"] },
  { words: ["free"], terms: ["free"] },
];

/** Words that pick a kind of listing ("events in Kigali"). */
const TYPE_WORDS: Record<string, ListingType> = {
  event: "event", events: "event",
  place: "place", places: "place",
  item: "item", items: "item", product: "item", products: "item",
};

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"];
const monthIndex = (w: string) => (MONTH_NAMES.includes(w) ? MONTH_NAMES.indexOf(w) : w === "sept" ? 8 : MONTH_SHORT.indexOf(w));

/** Towns, for "related searches" and for reading where a listing is. */
export const TOWNS = [
  "Kigali", "Musanze", "Rubavu", "Huye", "Nyanza", "Karongi", "Nyamagabe", "Bugesera", "Kayonza", "Rwamagana", "Gicumbi",
  "Burera", "Rusizi", "Muhanga", "Kinigi", "Nyamata", "Rutsiro", "Ngoma", "Kirehe", "Nyagatare", "Gatsibo",
];

/** "galleries" -> "gallery", "parks" -> "park", "churches" -> "church". */
function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

/** The spellings to try for one typed word. */
function forms(word: string): string[] {
  const out = new Set([word, singular(word)]);
  for (const group of SAME) {
    // "buta" already finds Huye while it is being typed.
    if (group.some((g) => g === word || (word.length >= 4 && g.startsWith(word)))) group.forEach((g) => out.add(g));
  }
  return [...out];
}

/** Edits between two words (add, drop, change or swap a letter); stops caring past `max`. */
function edits(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      if (row[j] < rowMin) rowMin = row[j];
    }
    if (rowMin > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/** How many letters can be wrong in a word this long. */
const allowed = (len: number) => (len >= 8 ? 2 : len >= 4 ? 1 : 0);

function nearly(typed: string, word: string): boolean {
  const max = allowed(typed.length);
  if (!max) return false;
  // Also against the start of the word, for a word still being typed.
  return edits(typed, word, max) <= max || (word.length > typed.length && edits(typed, word.slice(0, typed.length), max) <= max);
}

/* ------------------------------------------------------------------ */
/* Reading the search                                                  */
/* ------------------------------------------------------------------ */

export interface TimeWindow {
  key: string;
  /** "This weekend", "In March". */
  label: string;
  from: number;
  to: number;
}

const DAY = 864e5;
/** Start of a Kigali calendar month as a moment (Kigali is UTC+2 all year). */
const monthStart = (y: number, m: number) => Date.UTC(y, m, 1) - 2 * 3600e3;
const nextMonthStart = (y: number, m: number) => monthStart(m === 11 ? y + 1 : y, (m + 1) % 12);

/** Finds a time in the words and takes those words out. */
function readWhen(words: string[], now: number): { window: TimeWindow | null; rest: string[] } {
  const midnight = +new Date(kigaliIso(todayKigali())!); // start of today in Kigali
  const p = kigaliParts(now);
  const has = (w: string) => words.includes(w);
  const drop = (...ws: string[]) => words.filter((w) => !ws.includes(w));
  if (has("weekend")) {
    const toSunday = (7 - p.dow) % 7;
    const from = Math.max(now, midnight + (toSunday - 2) * DAY + 17 * 3600e3); // Friday 17:00
    return { window: { key: "weekend", label: "This weekend", from, to: midnight + (toSunday + 1) * DAY - 1 }, rest: drop("this", "weekend") };
  }
  if (has("week") && has("next")) {
    const toMonday = (8 - p.dow) % 7 || 7;
    return { window: { key: "next-week", label: "Next week", from: midnight + toMonday * DAY, to: midnight + (toMonday + 7) * DAY - 1 }, rest: drop("next", "week") };
  }
  if (has("week")) return { window: { key: "week", label: "Next 7 days", from: now, to: now + 7 * DAY }, rest: drop("this", "week") };
  if (has("today") || has("tonight")) return { window: { key: "today", label: "Today", from: now, to: midnight + DAY - 1 }, rest: drop("today", "tonight") };
  if (has("tomorrow")) return { window: { key: "tomorrow", label: "Tomorrow", from: midnight + DAY, to: midnight + 2 * DAY - 1 }, rest: drop("tomorrow") };
  if (has("month") && has("next")) {
    const y = p.m === 11 ? p.y + 1 : p.y, m = (p.m + 1) % 12;
    return { window: { key: "next-month", label: "Next month", from: monthStart(y, m), to: nextMonthStart(y, m) - 1 }, rest: drop("next", "month") };
  }
  if (has("month")) return { window: { key: "month", label: "This month", from: now, to: nextMonthStart(p.y, p.m) - 1 }, rest: drop("this", "month") };
  // A month by name ("march", "dec"), with a year if one is given.
  const i = words.findIndex((w) => monthIndex(w) >= 0);
  if (i >= 0) {
    const m = monthIndex(words[i]);
    const yearWord = words.find((w) => /^20\d\d$/.test(w));
    const y = yearWord ? Number(yearWord) : m < p.m ? p.y + 1 : p.y;
    const name = MONTH_NAMES[m][0].toUpperCase() + MONTH_NAMES[m].slice(1);
    return {
      window: { key: `m-${y}-${m}`, label: `In ${name} ${y}`, from: Math.max(now, monthStart(y, m)), to: nextMonthStart(y, m) - 1 },
      rest: words.filter((w, j) => j !== i && w !== yearWord),
    };
  }
  return { window: null, rest: words };
}

/** Is the event on at some point in the window? */
export function onDuring(l: Pick<Listing, "type" | "date" | "endsAt">, w: TimeWindow): boolean {
  if (l.type !== "event" || !l.date) return false;
  return +new Date(l.date) <= w.to && eventEndMs(l) >= w.from;
}

export interface Parsed {
  /** Words that must match (after spelling fixes). */
  words: string[];
  /** Words that may match but don't have to. */
  soft: string[];
  type: ListingType | null;
  when: TimeWindow | null;
}

function splitWords(q: string): string[] {
  let s = ` ${normalise(q)} `;
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  return s.split(" ").filter(Boolean);
}

function parse(all: string[], now: number): Parsed {
  const { window, rest } = readWhen(all, now);
  let type: ListingType | null = null;
  const keep: string[] = [];
  for (const w of rest) {
    if (TYPE_WORDS[w] && !type) type = TYPE_WORDS[w];
    else keep.push(w);
  }
  const main = keep.filter((w) => !SMALL_WORDS.has(w));
  // Only small words ("the who"): search for them as they are.
  const words = main.length || type || window ? main : keep;
  const hard = words.filter((w) => !SOFT_WORDS.has(w));
  return hard.length ? { words: hard, soft: words.filter((w) => SOFT_WORDS.has(w)), type, when: window } : { words, soft: [], type, when: window };
}

/* ------------------------------------------------------------------ */
/* Spelling                                                            */
/* ------------------------------------------------------------------ */

const KNOWN = new Set<string>([
  ...SMALL_WORDS, ...SOFT_WORDS, ...Object.keys(TYPE_WORDS), ...MONTH_NAMES, ...MONTH_SHORT,
  "week", "weekend", "today", "tonight", "tomorrow", "month",
  ...CONCEPTS.flatMap((c) => c.words), ...SAME.flat(), ...TOWNS.map((t) => normalise(t)),
]);

const vocabCache = new WeakMap<Listing[], Map<string, number>>();
/** Every word the listings use, with how often (names count more). */
function vocabulary(list: Listing[]): Map<string, number> {
  const cached = vocabCache.get(list);
  if (cached) return cached;
  const v = new Map<string, number>();
  const add = (s: string | null | undefined, weight: number) => {
    if (!s) return;
    for (const w of normalise(s).split(" ")) if (w.length >= 3 && !/\d/.test(w)) v.set(w, (v.get(w) ?? 0) + weight);
  };
  for (const l of list) {
    add(l.title, 5);
    add(l.category, 3);
    add(l.location?.name, 3);
    add(l.operator?.name, 3);
    add(l.description, 1);
  }
  for (const w of KNOWN) if (w.length >= 3) v.set(w, (v.get(w) ?? 0) + 2);
  vocabCache.set(list, v);
  return v;
}

/** The nearest real word to a word nobody uses, or null when it's fine as typed. */
function fixWord(word: string, vocab: Map<string, number>, typing: boolean): string | null {
  if (word.length < 4 || /\d/.test(word)) return null;
  if (forms(word).some((f) => vocab.has(f))) return null;
  // Still being typed: "gori" is fine while words start with it.
  if (typing) for (const w of vocab.keys()) if (w.startsWith(word)) return null;
  const max = allowed(word.length);
  let best: string | null = null, bestEdits = max + 1, bestCount = 0;
  for (const [known, count] of vocab) {
    // Against the word and its singular: "gorila" is one letter off "gorilla(s)".
    for (const w of new Set([known, singular(known)])) {
      if (Math.abs(w.length - word.length) > max) continue;
      const e = edits(word, w, max);
      if (e < bestEdits || (e === bestEdits && count > bestCount)) {
        best = w;
        bestEdits = e;
        bestCount = count;
      }
    }
  }
  return bestEdits <= max ? best : null;
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

interface Field {
  words: string[];
  weight: number;
  /** Long text: whole words and word starts only. */
  long?: boolean;
}

function fieldsOf(l: Listing): Field[] {
  const words = (s?: string | null) => (s ? normalise(s).split(" ").filter(Boolean) : []);
  return [
    { words: words(l.title), weight: 10 },
    { words: words(l.category), weight: 6 },
    { words: words(l.location?.name), weight: 5 },
    { words: words(l.operator?.name), weight: 5 },
    { words: words(`${TYPES[l.type].label} ${TYPES[l.type].plural}`), weight: 3 },
    { words: words(l.description), weight: 1.5, long: true },
  ];
}

/** Best score of one word in a listing. */
function scoreTerm(term: string, fs: Field[], typos: boolean): number {
  let best = 0;
  for (const form of forms(term)) {
    for (const f of fs) {
      for (const w of f.words) {
        let s = 0;
        if (w === form || singular(w) === form) s = f.weight;
        else if (form.length >= 2 && w.startsWith(form)) s = f.weight * (f.long ? 0.6 : 0.75);
        else if (!f.long && form.length >= 4 && w.includes(form)) s = f.weight * 0.5;
        else if (typos && !f.long && nearly(form, w)) s = f.weight * 0.3;
        if (s > best) best = s;
      }
    }
  }
  return best;
}

/** A phrase such as "day trip": its words next to each other in one field. */
function scorePhrase(phrase: string, fs: Field[]): number {
  const want = phrase.split(" ");
  let best = 0;
  for (const f of fs) {
    for (let i = 0; i + want.length <= f.words.length; i++) {
      if (want.every((w, j) => f.words[i + j].startsWith(w))) best = Math.max(best, f.weight);
    }
  }
  return best;
}

const conceptsFor = (word: string) => CONCEPTS.filter((c) => c.words.includes(word) || c.words.includes(singular(word)));

/**
 * Score of one search word: the word itself, or what it means. Being in the
 * right category adds to the best related word found, so a concert (Music)
 * beats a festival that only mentions music.
 */
function scoreWord(word: string, l: Listing, fs: Field[], typos: boolean): number {
  let best = scoreTerm(word, fs, typos);
  for (const c of conceptsFor(word)) {
    let terms = 0;
    for (const t of c.terms) terms = Math.max(terms, (t.includes(" ") ? scorePhrase(t, fs) : scoreTerm(t, fs, false)) * 0.55);
    const inCat = c.cats?.includes(l.category) || (c.items && l.type === "item");
    let s = terms + (inCat ? 5 : 0);
    // "free": the price says so.
    if (c.words.includes("free") && (l.price === 0 || l.priceRange === "Free entry")) s = Math.max(s, 8);
    if (s > best) best = s;
  }
  return best;
}

export interface SearchResult<T extends Listing> {
  /** As typed. */
  query: string;
  /** The search with its spelling fixed, or null when nothing was fixed. */
  fixed: string | null;
  parsed: Parsed;
  /** Match every word, best first. */
  results: T[];
  /** Match some of the words (only when there were several), best first. */
  partial: T[];
  /** Like the best results (same category or town), not already in them. */
  related: T[];
  /** Words to mark in titles and text. */
  highlight: string[];
}

function match<T extends Listing>(list: T[], q: string, now: number, fixedWords: string[], fixed: string | null): SearchResult<T> {
  const parsed = parse(fixedWords, now);
  const { words, soft, type, when } = parsed;
  const base: SearchResult<T> = { query: q, fixed, parsed, results: [], partial: [], related: [], highlight: [] };
  if (!words.length && !type && !when) return { ...base, results: q.trim() ? [] : list };

  const pool = list.filter((l) => (!type || l.type === type) && (!when || onDuring(l, when)));
  const phrase = words.join(" ");
  const scored = pool.map((l) => {
    const fs = fieldsOf(l);
    const per = words.map((w) => scoreWord(w, l, fs, false));
    // A word that matches nothing as typed may be a slip in a name ("kivumbe").
    per.forEach((s, i) => {
      if (!s) per[i] = scoreWord(words[i], l, fs, true);
    });
    const hits = per.filter((s) => s > 0).length;
    let score = per.reduce((a, b) => a + b, 0) + soft.reduce((a, w) => a + scoreTerm(w, fs, false) * 0.3, 0);
    // The whole search in the name, as whole words: the strongest sign.
    const title = ` ${fs[0].words.join(" ")} `;
    if (phrase && title.includes(` ${phrase} `)) score += title.trimStart().startsWith(`${phrase} `) ? 12 : 8;
    else if (phrase && words.length > 1 && title.includes(` ${phrase}`)) score += 4;
    return { l, score, hits };
  });
  const soonest = (a: T, b: T) => (a.type === "event" && b.type === "event" ? +new Date(a.date || 0) - +new Date(b.date || 0) : 0);
  const byScore = (a: { l: T; score: number }, b: { l: T; score: number }) => b.score - a.score || soonest(a.l, b.l);

  let results: T[], partial: T[] = [];
  if (!words.length) {
    // Only a kind or a time ("events this weekend"): all of it, events soonest first.
    results = [...pool].sort((a, b) => (a.type === "event" ? 0 : 1) - (b.type === "event" ? 0 : 1) || soonest(a, b));
  } else {
    results = scored.filter((r) => r.hits === words.length).sort(byScore).map((r) => r.l);
    if (words.length > 1) {
      partial = scored.filter((r) => r.hits > 0 && r.hits < words.length).sort((a, b) => b.hits - a.hits || byScore(a, b)).map((r) => r.l);
    }
  }

  // Related: same category (or what the words mean) or same town as the best few.
  const shown = new Set([...results, ...partial].map((l) => l.id));
  const top = (results.length ? results : partial).slice(0, 4);
  const cats = new Set(top.map((l) => l.category));
  words.forEach((w) => conceptsFor(w).forEach((c) => c.cats?.forEach((x) => cats.add(x))));
  const towns = new Set(top.map((l) => townOf(l)).filter(Boolean));
  const related = list
    .filter((l) => !shown.has(l.id) && (!type || l.type === type) && (!when || onDuring(l, when)))
    .map((l) => ({ l, s: (cats.has(l.category) ? 3 : 0) + (towns.has(townOf(l)) ? 1.5 : 0) + (top.some((t) => t.type === l.type) ? 0.5 : 0) }))
    .filter((r) => r.s >= 3)
    .sort((a, b) => b.s - a.s || soonest(a.l, b.l))
    .slice(0, 8)
    .map((r) => r.l);

  const highlight = new Set<string>();
  for (const w of words) {
    forms(w).forEach((f) => highlight.add(f));
    conceptsFor(w).forEach((c) => c.terms.forEach((t) => !t.includes(" ") && highlight.add(t)));
  }
  return { ...base, results, partial, related, highlight: [...highlight] };
}

/**
 * Runs a search over listings. Spelling is fixed only when the fixed search
 * finds something; `exact` turns fixing off ("Search instead for").
 */
export function runSearch<T extends Listing>(list: T[], q: string, opts: { now?: number; exact?: boolean } = {}): SearchResult<T> {
  const now = opts.now ?? Date.now();
  const typed = splitWords(q);
  if (!opts.exact && typed.length) {
    const vocab = vocabulary(list);
    // The last word may still be being typed, unless a space follows it.
    const typing = !/\s$/.test(q);
    const fixedWords = typed.map((w, i) => fixWord(w, vocab, typing && i === typed.length - 1) ?? w);
    if (fixedWords.join(" ") !== typed.join(" ")) {
      const r = match(list, q, now, fixedWords, fixedWords.join(" "));
      if (r.results.length || r.partial.length) return r;
    }
  }
  return match(list, q, now, typed, null);
}

/** The listings that match, best first. An empty search gives everything back in its own order. */
export function searchListings<T extends Listing>(list: T[], q: string): T[] {
  if (!q.trim()) return list;
  const r = runSearch(list, q);
  return r.results.length ? r.results : r.partial;
}

/** The town a listing is in, from its address ("Kinigi, Musanze" -> "Musanze"). */
export function townOf(l: Pick<Listing, "location">): string | null {
  const name = l.location?.name;
  if (!name) return null;
  const words = ` ${normalise(name)} `;
  // The town named last wins: "Gisozi, Kigali" is Kigali.
  let found: string | null = null, at = -1;
  for (const t of TOWNS) {
    const i = words.lastIndexOf(` ${normalise(t)} `);
    if (i > at) {
      at = i;
      found = t;
    }
  }
  return found;
}

/** Categories whose name (or meaning) matches and that have something in them. */
export function searchCategories(list: Listing[], q: string): { type: Listing["type"]; category: string; count: number }[] {
  const { words } = parse(splitWords(q), Date.now());
  if (!words.length) return [];
  const found = new Map<string, { type: Listing["type"]; category: string; count: number }>();
  for (const l of list) {
    const key = `${l.type}|${l.category}`;
    const have = found.get(key);
    if (have) have.count++;
    else if (
      words.every((t) =>
        forms(t).some((f) => normalise(l.category).split(" ").some((w) => w.startsWith(f))) || conceptsFor(t).some((c) => c.cats?.includes(l.category)),
      )
    ) {
      found.set(key, { type: l.type, category: l.category, count: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}

/**
 * Searches people might try next, each one known to find something: the
 * towns and categories of the best results, and dates for events.
 */
export function relatedSearches(list: Listing[], r: SearchResult<Listing>, max = 6): string[] {
  const top = (r.results.length ? r.results : r.partial.length ? r.partial : r.related).slice(0, 6);
  const typed = normalise(r.fixed ?? r.query);
  const out: string[] = [];
  const tryAdd = (s: string) => {
    const n = normalise(s);
    if (out.length >= max || n === typed || out.some((o) => normalise(o) === n)) return;
    if (runSearch(list, s, { exact: true }).results.length) out.push(s);
  };
  const head = r.parsed.words.filter((w) => !TOWNS.some((t) => normalise(t) === w)).join(" ");
  const towns = [...new Set(top.map((l) => townOf(l)).filter((t): t is string => !!t))];
  const cats = [...new Set(top.map((l) => l.category))];
  for (const t of towns.slice(0, 3)) if (head && !typed.includes(normalise(t))) tryAdd(`${head} in ${t}`);
  for (const c of cats.slice(0, 3)) tryAdd(c);
  if (top.some((l) => l.type === "event")) ["Events this weekend", "Events this month", "Events next month"].forEach(tryAdd);
  for (const t of towns.slice(0, 3)) if (!typed.includes(normalise(t))) tryAdd(`Things to do in ${t}`);
  return out;
}

/** Ways to finish the last word being typed, from words the listings use: "muse" -> "museum". */
export function completions(list: Listing[], q: string, max = 3): string[] {
  const typed = normalise(q);
  if (!typed || /\s$/.test(q)) return [];
  const parts = typed.split(" ");
  const last = parts.pop()!;
  if (last.length < 2) return [];
  const before = parts.length ? `${parts.join(" ")} ` : "";
  const counts = new Map<string, number>();
  const add = (w: string, n: number) => {
    if (w.length > last.length && w.startsWith(last) && !/\d/.test(w) && !SMALL_WORDS.has(w)) counts.set(w, (counts.get(w) ?? 0) + n);
  };
  for (const l of list) {
    normalise(l.title).split(" ").forEach((w) => add(w, 3));
    normalise(l.category).split(" ").forEach((w) => add(w, 2));
    normalise(l.location?.name ?? "").split(" ").forEach((w) => add(w, 2));
    normalise(l.description).split(" ").forEach((w) => w.length >= 6 && add(w, 0.5));
  }
  for (const c of CONCEPTS) c.words.forEach((w) => add(w, 1));
  ["events", "places"].forEach((w) => add(w, 4));
  const out: string[] = [];
  for (const [w] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    if (out.length >= max) break;
    // Plural and singular of the same word: keep one.
    if (out.some((o) => singular(o.split(" ").pop()!) === singular(w))) continue;
    const s = `${before}${w}`;
    if (runSearch(list, s, { exact: true }).results.length) out.push(s);
  }
  return out;
}

/** A short piece of the description, starting at the first sentence with a matched word. */
export function snippet(text: string, terms: string[], len = 170): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= len) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) ?? [clean];
  const hit = sentences.findIndex((s) => normalise(s).split(" ").some((w) => terms.some((t) => t.length >= 3 && w.startsWith(t))));
  let out = (hit > 0 ? sentences.slice(hit).join("") : clean).trim();
  if (out.length > len) out = `${out.slice(0, len).replace(/\s+\S*$/, "")}...`;
  return hit > 0 ? `...${out}` : out;
}

/** Splits text into pieces, marking the words that match the search. */
export function markWords(text: string, terms: string[]): { text: string; mark: boolean }[] {
  if (!terms.length) return [{ text, mark: false }];
  const out: { text: string; mark: boolean }[] = [];
  for (const piece of text.split(/([\s,.;:!?()"“”/]+)/)) {
    if (!piece) continue;
    const n = normalise(piece);
    const mark = !!n && !n.includes(" ") && terms.some((t) => (t.length >= 3 ? n.startsWith(t) : n === t) || (n.length >= 3 && singular(n) === t));
    const prev = out[out.length - 1];
    if (prev && prev.mark === mark) prev.text += piece;
    else out.push({ text: piece, mark });
  }
  return out;
}

/* Recent searches, kept on this device only (never sent anywhere). */
const RECENT_KEY = "epiphany.recentSearches";
export function recentSearches(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}
export function rememberSearch(q: string): void {
  const s = q.trim().replace(/\s+/g, " ");
  if (!s || s.length > 80) return;
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([s, ...recentSearches().filter((x) => normalise(x) !== normalise(s))].slice(0, 6)));
  } catch {
    /* Private mode: nothing to remember. */
  }
}
export function forgetSearch(q: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentSearches().filter((x) => x !== q)));
  } catch {
    /* Nothing stored. */
  }
}
