/**
 * Listing search, shared by the search box and Explore.
 * Every word typed has to match somewhere, in any order. Accents, capitals and
 * plurals don't matter. Best matches come first (the name counts most). Typos
 * are only forgiven when nothing matches as typed, so they never add noise.
 */
import { TYPES } from "./constants";
import type { Listing } from "./types";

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

const SMALL_WORDS = new Set(["a", "an", "and", "at", "for", "in", "near", "of", "on", "the", "to"]);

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

/** "galleries" -> "gallery", "parks" -> "park". */
function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  return word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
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

export function queryWords(q: string): string[] {
  const all = normalise(q).split(" ").filter(Boolean);
  const main = all.filter((w) => !SMALL_WORDS.has(w));
  return main.length ? main : all;
}

/** Edits between two words (add, drop, change or swap a letter); stops caring past `max`. */
function edits(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

function nearly(typed: string, word: string): boolean {
  if (typed.length < 4) return false;
  const max = typed.length >= 8 ? 2 : 1;
  // Also against the start of the word, for a word still being typed.
  return edits(typed, word, max) <= max || (word.length > typed.length && edits(typed, word.slice(0, typed.length), max) <= max);
}

interface Field {
  words: string[];
  weight: number;
  /** Long text: whole words and word starts only, no typos. */
  long?: boolean;
}

function fields(l: Listing): Field[] {
  const words = (s?: string | null) => (s ? normalise(s).split(" ") : []);
  return [
    { words: words(l.title), weight: 10 },
    { words: words(l.category), weight: 6 },
    { words: words(l.location?.name), weight: 5 },
    { words: words(l.operator?.name), weight: 5 },
    { words: words(`${TYPES[l.type].label} ${TYPES[l.type].plural}`), weight: 3 },
    { words: words(l.description), weight: 1, long: true },
  ];
}

function scoreWord(typed: string, fs: Field[], typos: boolean): number {
  let best = 0;
  for (const form of forms(typed)) {
    for (const f of fs) {
      for (const w of f.words) {
        let s = 0;
        if (w === form) s = f.weight;
        else if (w.startsWith(form)) s = f.weight * 0.8;
        else if (!f.long && form.length >= 3 && w.includes(form)) s = f.weight * 0.5;
        else if (typos && !f.long && (nearly(form, w) || nearly(form, singular(w)))) s = f.weight * 0.3;
        if (s > best) best = s;
      }
    }
  }
  return best;
}

/** The listings that match, best first. An empty search gives everything back in its own order. */
export function searchListings<T extends Listing>(list: T[], q: string): T[] {
  const typed = queryWords(q);
  if (!typed.length) return q.trim() ? [] : list;
  const phrase = typed.join(" ");
  const rows = list.map((l) => ({ l, fs: fields(l) }));
  const run = (typos: boolean) =>
    rows
      .map(({ l, fs }) => {
        let total = 0;
        for (const w of typed) {
          const s = scoreWord(w, fs, typos);
          if (!s) return { l, score: 0 };
          total += s;
        }
        const title = fs[0].words.join(" ");
        if (title.startsWith(phrase)) total += 10;
        else if (title.includes(phrase)) total += 5;
        return { l, score: total };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
  const exact = run(false);
  return (exact.length ? exact : run(true)).map((r) => r.l);
}

/** Categories whose name matches and that have something in them. */
export function searchCategories(list: Listing[], q: string): { type: Listing["type"]; category: string; count: number }[] {
  const typed = queryWords(q);
  if (!typed.length) return [];
  const found = new Map<string, { type: Listing["type"]; category: string; count: number }>();
  for (const l of list) {
    const key = `${l.type}|${l.category}`;
    const have = found.get(key);
    if (have) have.count++;
    else if (typed.every((t) => forms(t).some((f) => normalise(l.category).split(" ").some((w) => w.startsWith(f))))) {
      found.set(key, { type: l.type, category: l.category, count: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}
