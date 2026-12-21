import { useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowRight, CalendarDays, ChevronDown, Map as MapIcon, MapPin, Search as SearchIcon, SearchX, Sparkles } from "lucide-react";
import { AddToTripButton } from "@/components/AddToTrip";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { Layout } from "@/components/Layout";
import { ListingCard, priceLabel } from "@/components/ListingCard";
import { ListingImage } from "@/components/ListingImage";
import { LoadError } from "@/components/LoadError";
import { Marked, SearchBar, searchUrl, STARTERS } from "@/components/SearchBar";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { CATEGORY_ICON, TYPES, TYPE_ORDER } from "@/lib/constants";
import { fmtWhen } from "@/lib/format";
import { relatedSearches, runSearch, snippet, townOf } from "@/lib/search";
import { listListings } from "@/lib/store";
import type { Listing, ListingType } from "@/lib/types";

const PAGE = 10;
const href = (l: Listing) => `/listing/${encodeURIComponent(l.id)}`;

/** "Event · Music · Kigali": what it is and where, above the name. */
function Crumbs({ l }: { l: Listing }) {
  const Icon = CATEGORY_ICON[l.category] ?? TYPES[l.type].icon;
  const town = townOf(l);
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <Icon className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" />
      <span className="truncate">{[TYPES[l.type].label, l.category, town].filter(Boolean).join(" · ")}</span>
    </p>
  );
}

/** When (events) or the price, then where. */
function Facts({ l }: { l: Listing }) {
  const price = priceLabel(l);
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {l.type === "event" && l.date && (
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <CalendarDays className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
          {fmtWhen(l)}
        </span>
      )}
      {l.location?.name && (
        <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{l.location.name}</span>
        </span>
      )}
      {price && <span className="font-medium text-gold">{price}</span>}
    </div>
  );
}

/** The best match, shown large at the top. */
function TopResult({ l, terms }: { l: Listing; terms: string[] }) {
  return (
    <article className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-sm sm:flex">
      <Link to={href(l)} className="block sm:w-[42%] sm:shrink-0" tabIndex={-1} aria-hidden="true">
        <ListingImage listing={l} className="aspect-[16/9] h-full w-full sm:aspect-auto sm:min-h-[15rem]" sizes="(min-width: 640px) 40vw, 100vw" eager alt="" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4 sm:p-5">
        <p className="inline-flex w-fit items-center gap-1 rounded-full bg-gold/15 px-2.5 py-1 text-xs font-semibold text-gold">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Top result
        </p>
        <Crumbs l={l} />
        <h2 className="text-xl font-bold leading-snug sm:text-2xl">
          <Link to={href(l)} className="decoration-gold decoration-2 underline-offset-4 hover:underline">
            <Marked text={l.title} terms={terms} />
          </Link>
        </h2>
        <Facts l={l} />
        {l.description && (
          <p className="line-clamp-4 text-sm leading-relaxed text-muted-foreground">
            <Marked text={snippet(l.description, terms, 260)} terms={terms} />
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Button asChild variant="gold">
            <Link to={href(l)}>
              See details
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          <AddToTripButton listing={l} />
        </div>
      </div>
    </article>
  );
}

/** One result, the way a search engine lists it: what and where, the name as a link, a snippet, and a photo. */
function ResultRow({ l, terms }: { l: Listing; terms: string[] }) {
  return (
    <article className="flex gap-4 border-b border-border py-5 last:border-b-0">
      <div className="min-w-0 flex-1 space-y-1.5">
        <Crumbs l={l} />
        <h3 className="text-lg font-semibold leading-snug">
          <Link to={href(l)} className="decoration-gold decoration-2 underline-offset-4 hover:underline">
            <Marked text={l.title} terms={terms} />
          </Link>
        </h3>
        <Facts l={l} />
        {l.description && (
          <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
            <Marked text={snippet(l.description, terms)} terms={terms} />
          </p>
        )}
      </div>
      <Link to={href(l)} className="shrink-0 self-start" tabIndex={-1} aria-hidden="true">
        <ListingImage listing={l} className="h-24 w-24 rounded-xl sm:h-28 sm:w-36" sizes="144px" alt="" />
      </Link>
    </article>
  );
}

/** A list that shows ten at a time. */
function Results({ list, terms }: { list: Listing[]; terms: string[] }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      <div>{list.slice(0, shown).map((l) => <ResultRow key={l.id} l={l} terms={terms} />)}</div>
      {list.length > shown && (
        <Button variant="outline" className="mt-3 w-full sm:w-auto" onClick={() => setShown((n) => n + PAGE)}>
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
          Show more results ({list.length - shown} more)
        </Button>
      )}
    </>
  );
}

function SuggestionChips({ items, label }: { items: string[]; label: string }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {items.map((s) => (
        <li key={s}>
          <Link
            to={searchUrl(s)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium transition-colors hover:border-gold hover:text-foreground"
          >
            <SearchIcon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            {s}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Search results, like a web search: the best match on top, the rest with the
 * matched words in bold, tabs by kind, spelling fixes, listings related to the
 * search and other searches to try.
 */
export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const q = params.get("q") ?? "";
  const exact = params.get("exact") === "1";
  const rawTab = params.get("type");
  const tab: "all" | ListingType = rawTab === "event" || rawTab === "place" || rawTab === "item" ? rawTab : "all";
  const { data, loading, error, reload } = useStoreQuery(() => listListings(), []);
  const list = useMemo(() => data ?? [], [data]);

  const r = useMemo(() => (q.trim() ? runSearch(list, q, { exact }) : null), [list, q, exact]);
  const main = useMemo(() => (r ? (r.results.length ? r.results : r.partial) : []), [r]);
  const closest = !!r && !r.results.length && r.partial.length > 0;
  const counts = useMemo(() => {
    const c: Record<ListingType, number> = { event: 0, place: 0, item: 0 };
    main.forEach((l) => c[l.type]++);
    return c;
  }, [main]);
  const inTab = tab === "all" ? main : main.filter((l) => l.type === tab);
  // A strong first match gets the big card (not when only some words matched).
  const top = !closest && inTab.length > 1 ? inTab[0] : null;
  const rest = top ? inTab.slice(1) : inTab;
  const alsoSome = r && r.results.length ? r.partial.filter((l) => tab === "all" || l.type === tab) : [];
  const related = r ? r.related.filter((l) => tab === "all" || l.type === tab) : [];
  const nextSearches = useMemo(() => (r && list.length ? relatedSearches(list, r) : []), [list, r]);
  const starters = useMemo(() => STARTERS.filter((s) => list.length && runSearch(list, s, { exact: true }).results.length).slice(0, 8), [list]);
  const cats = useMemo(() => {
    const m = new Map<string, { type: ListingType; category: string; count: number }>();
    for (const l of main) {
      const k = `${l.type}|${l.category}`;
      const have = m.get(k);
      if (have) have.count++;
      else m.set(k, { type: l.type, category: l.category, count: 1 });
    }
    return [...m.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  }, [main]);

  const setTab = (t: "all" | ListingType) => {
    const next = new URLSearchParams(params);
    if (t === "all") next.delete("type");
    else next.set("type", t);
    setParams(next, { replace: true });
  };
  const when = r?.parsed.when;
  const kind = r?.parsed.type;
  const terms = r?.highlight ?? [];

  return (
    <Layout title={q ? `${q}: search` : "Search"}>
      <section className="border-b border-border bg-secondary/40">
        <div className="container pb-0 pt-5 md:pt-8">
          <h1 className="sr-only">{q ? `Search results for ${q}` : "Search Epiphany"}</h1>
          <div data-search-anchor className="max-w-3xl">
            <SearchBar key={q} initial={q} size="lg" autoFocus={!q || !!(state as { focusSearch?: boolean } | null)?.focusSearch} />
          </div>
          {q && main.length > 0 && (
            <div className="scrollbar-none -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-3" role="group" aria-label="Show">
              <Chip active={tab === "all"} onClick={() => setTab("all")}>All <span className="opacity-70">{main.length}</span></Chip>
              {TYPE_ORDER.filter((t) => counts[t] > 0).map((t) => {
                const Icon = TYPES[t].icon;
                return (
                  <Chip key={t} active={tab === t} onClick={() => setTab(t)}>
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {TYPES[t].plural} <span className="opacity-70">{counts[t]}</span>
                  </Chip>
                );
              })}
            </div>
          )}
          {!(q && main.length > 0) && <div className="h-5 md:h-8" />}
        </div>
      </section>

      <div className="container py-6 md:py-8">
        {loading ? (
          <div className="max-w-3xl space-y-4" aria-busy="true">
            <div className="h-56 animate-pulse rounded-2xl bg-secondary" />
            {Array.from({ length: 3 }, (_, i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-secondary" />)}
          </div>
        ) : error ? (
          <LoadError title="Search didn't load" message={error} onRetry={reload} />
        ) : !q.trim() ? (
          <div className="max-w-3xl space-y-8">
            <section>
              <h2 className="mb-3 text-lg font-semibold">Popular searches</h2>
              <SuggestionChips items={starters} label="Popular searches" />
            </section>
            <section>
              <h2 className="mb-3 text-lg font-semibold">Browse</h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {TYPE_ORDER.map((t) => {
                  const Icon = TYPES[t].icon;
                  const n = list.filter((l) => l.type === t).length;
                  return (
                    <Link key={t} to={`/explore?type=${t}`} className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-card px-4 transition-colors hover:border-gold">
                      <Icon className="h-5 w-5 text-gold" aria-hidden="true" />
                      <span className="flex-1 font-medium">{TYPES[t].plural}</span>
                      <span className="text-sm text-muted-foreground">{n}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem] xl:gap-12">
            <div className="min-w-0 max-w-3xl">
              {/* What the search was read as. */}
              <div className="mb-4 space-y-1.5 text-sm" aria-live="polite">
                {r?.fixed && (
                  <p className="text-base">
                    Showing results for{" "}
                    <Link to={searchUrl(r.fixed)} className="font-semibold italic text-gold underline-offset-4 hover:underline">{r.fixed}</Link>
                    <span className="block text-sm text-muted-foreground sm:inline sm:pl-2">
                      Search instead for{" "}
                      <Link to={`${searchUrl(q)}&exact=1`} className="underline underline-offset-4 hover:text-foreground">{q}</Link>
                    </span>
                  </p>
                )}
                <p className="text-muted-foreground">
                  {inTab.length
                    ? `${inTab.length} ${inTab.length === 1 ? "result" : "results"}${closest ? " that match some of your words" : ""}`
                    : "No results"}
                  {(when || kind) && (
                    <>
                      {" "}for{" "}
                      {kind && <span className="font-medium text-foreground">{TYPES[kind].plural.toLowerCase()}</span>}
                      {kind && when && " "}
                      {when && <span className="font-medium text-foreground">{when.label.toLowerCase()}</span>}
                    </>
                  )}
                </p>
              </div>

              {inTab.length === 0 ? (
                <EmptyState
                  level={2}
                  icon={SearchX}
                  title={`Nothing matches "${q}" yet`}
                  action={
                    <Button asChild variant="outline">
                      <Link to="/explore">Browse everything</Link>
                    </Button>
                  }
                >
                  {when
                    ? `No events are listed for ${when.label.toLowerCase()} yet. Try a later date, or a place to visit.`
                    : "Try a different word, a town such as Musanze or Huye, or one of the popular searches."}
                </EmptyState>
              ) : (
                <div className="space-y-2">
                  <h2 className={closest ? "text-lg font-semibold" : "sr-only"}>{closest ? "Closest matches" : "Results"}</h2>
                  {top && <TopResult l={top} terms={terms} />}
                  <Results key={`${q}|${tab}`} list={rest} terms={terms} />
                </div>
              )}

              {alsoSome.length > 0 && (
                <section className="mt-10">
                  <h2 className="text-lg font-semibold">Matching some of your words</h2>
                  <Results key={`some|${q}|${tab}`} list={alsoSome} terms={terms} />
                </section>
              )}

              {related.length > 0 && (
                <section className="mt-10">
                  <h2 className="mb-4 text-lg font-semibold">Related to "{r?.fixed ?? q}"</h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {related.slice(0, 6).map((l) => <ListingCard key={l.id} listing={l} sizes="(min-width: 640px) 33vw, 128px" />)}
                  </div>
                </section>
              )}

              {/* Phones: the side panel's searches come after the results. */}
              <div className="mt-10 space-y-8 lg:hidden">
                {nextSearches.length > 0 && (
                  <section>
                    <h2 className="mb-3 text-lg font-semibold">Related searches</h2>
                    <SuggestionChips items={nextSearches} label="Related searches" />
                  </section>
                )}
                {!main.length && starters.length > 0 && (
                  <section>
                    <h2 className="mb-3 text-lg font-semibold">Popular searches</h2>
                    <SuggestionChips items={starters} label="Popular searches" />
                  </section>
                )}
              </div>
            </div>

            <aside className="hidden space-y-8 lg:block" aria-label="More to explore">
              {nextSearches.length > 0 && (
                <section>
                  <h2 className="mb-3 font-semibold">Related searches</h2>
                  <SuggestionChips items={nextSearches} label="Related searches" />
                </section>
              )}
              {!main.length && starters.length > 0 && (
                <section>
                  <h2 className="mb-3 font-semibold">Popular searches</h2>
                  <SuggestionChips items={starters} label="Popular searches" />
                </section>
              )}
              {cats.length > 0 && (
                <section>
                  <h2 className="mb-3 font-semibold">Browse these categories</h2>
                  <ul className="space-y-1">
                    {cats.map((c) => {
                      const Icon = CATEGORY_ICON[c.category] ?? TYPES[c.type].icon;
                      return (
                        <li key={`${c.type}|${c.category}`}>
                          <Link
                            to={`/explore?type=${c.type}&cat=${encodeURIComponent(c.category)}`}
                            className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-accent"
                          >
                            <Icon className="h-4 w-4 text-gold" aria-hidden="true" />
                            <span className="flex-1">{c.category}</span>
                            <span className="text-muted-foreground">{c.count}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {main.length > 0 && (
                <Link to={tab === "all" ? "/map" : `/map?type=${tab}`} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-gold hover:underline">
                  <MapIcon className="h-4 w-4" aria-hidden="true" />
                  Open the map
                </Link>
              )}
            </aside>
          </div>
        )}
      </div>
    </Layout>
  );
}
