import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import { Compass, Loader2, LocateFixed, Map as MapIcon, Search, SearchX, X } from "lucide-react";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Layout, PageHeader } from "@/components/Layout";
import { ListingCard, ListingCardSkeleton } from "@/components/ListingCard";
import { ListingRow } from "@/components/ListingRow";
import { Button } from "@/components/ui/button";
import { useMediaQuery, usePosition, useStoreQuery } from "@/hooks/use-store";
import { CATEGORIES, CATEGORY_ICON, TYPES } from "@/lib/constants";
import { eventEndMs, kigaliIso, kigaliParts, km, todayKigali } from "@/lib/format";
import { searchListings } from "@/lib/search";
import { listListings } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Listing, ListingType } from "@/lib/types";

type When = "today" | "weekend" | "week";
const WHENS: [When, string][] = [["today", "Today"], ["weekend", "This weekend"], ["week", "Next 7 days"]];

const HEAD: Record<"all" | ListingType, { title: string; sub: string }> = {
  all: { title: "Explore", sub: "Events, places and things to buy across Rwanda" },
  event: { title: "Events", sub: "Concerts, sports, classes and festivals" },
  place: { title: "Places", sub: "Parks, memorials, galleries, markets and more" },
  item: { title: "Shop", sub: "Crafts, fashion and coffee from local makers" },
};

/** Is the event on at some point in the window (a 9-day race counts every day it runs)? */
function inWindow(l: { date?: string | null; endsAt?: string | null }, when: When) {
  if (!l.date) return false;
  // Days are Kigali days, whatever the visitor's own time zone.
  const now = Date.now();
  const midnight = +new Date(kigaliIso(todayKigali())!); // start of today in Kigali
  let from = now, to = midnight + 864e5 - 1; // today: until 23:59:59 Kigali
  if (when === "week") to = now + 7 * 864e5;
  if (when === "weekend") {
    const toSunday = (7 - kigaliParts(now).dow) % 7;
    to = midnight + (toSunday + 1) * 864e5 - 1; // Sunday 23:59:59
    from = midnight + (toSunday - 2) * 864e5 + 17 * 3600e3; // Friday 17:00
  }
  const start = +new Date(l.date);
  // Without an end date, an event is "on" at its start time only.
  const over = l.endsAt ? eventEndMs(l) : start;
  // Today / this week: anything not over yet (past events are already gone).
  return start <= to && (when !== "weekend" || over >= from);
}

export default function Explore() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navType = useNavigationType();
  const { focusSearch, typed } = (location.state ?? {}) as { focusSearch?: boolean; typed?: boolean };
  // Opened from the header's search pill: straight into the search box.
  useEffect(() => {
    if (focusSearch) document.getElementById("explore-q")?.focus({ preventScroll: true });
  }, [focusSearch]);
  const rawType = params.get("type");
  const type: "all" | ListingType = rawType === "event" || rawType === "place" || rawType === "item" ? rawType : "all";
  const cat = params.get("cat");
  const q = params.get("q") ?? "";
  // The box keeps its own text: the address catches up a moment later, and
  // fast typing would lose letters if the box waited for it. Anything else
  // that changes the search (Back, a link, Clear filters) updates the box.
  const [text, setText] = useState(q);
  useEffect(() => {
    if (!typed || navType === "POP") setText(q);
  }, [location.key, typed, navType, q]);
  const when = (params.get("when") as When | null) ?? null;
  const { pos, locating, error: posError, toggle } = usePosition();
  const { data, loading, error, reload } = useStoreQuery(() => listListings(), []);
  // Phones get compact rows (quicker to skim, lighter on data); wider screens get cards.
  const wide = useMediaQuery("(min-width: 640px)");

  const set = (patch: Record<string, string | null>, state?: { typed: boolean }) => {
    const next = new URLSearchParams(params);
    next.delete("near");
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true, state });
  };

  const results = useMemo(() => {
    const list = (data ?? []).filter((l: Listing) => {
      if (type !== "all" && l.type !== type) return false;
      if (cat && l.category !== cat) return false;
      if (when && (l.type !== "event" || !inWindow(l, when))) return false;
      return true;
    });
    // Already best match first; "Near me" still puts the nearest first.
    if (q.trim() && !pos) return searchListings(list, q);
    return searchListings(list, q).sort((a, b) => {
      if (pos && a.location?.lat != null && b.location?.lat != null) {
        return km(pos, { lat: a.location.lat, lng: a.location.lng! }) - km(pos, { lat: b.location.lat, lng: b.location.lng! });
      }
      if (a.type === "event" && b.type === "event") return new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime();
      return 0;
    });
  }, [data, type, cat, q, when, pos]);

  // Nothing under these filters: how many the same words find across everything.
  const elsewhere = useMemo(
    () => (!results.length && q.trim() && (type !== "all" || cat || when) ? searchListings(data ?? [], q).length : 0),
    [results, data, q, type, cat, when],
  );

  const head = HEAD[type];
  const filtersOn = !!(cat || q || when);
  // Nothing of this type at all: no time or category filters to pick from.
  const typeEmpty = type !== "all" && !loading && !error && !(data ?? []).some((l) => l.type === type);
  const EmptyIcon = filtersOn ? SearchX : type === "all" ? Compass : TYPES[type].icon;

  return (
    <Layout title={head.title}>
      <PageHeader title={head.title} subtitle={head.sub}>
        <div className="flex max-w-3xl flex-col gap-2 sm:flex-row">
          <div data-search-anchor className="light relative flex-1">
            <label htmlFor="explore-q" className="sr-only">Search</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="explore-q"
              type="search"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                set({ q: e.target.value || null }, { typed: true });
              }}
              placeholder={type === "item" ? "Search crafts, coffee, fashion..." : type === "event" ? "Search events..." : "Search by name, area or category..."}
              enterKeyHint="search"
              className="h-12 w-full rounded-xl border-0 bg-background pl-9 pr-3 text-base text-foreground shadow-lg placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--gold))]"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={toggle}
              aria-pressed={!!pos}
              disabled={locating}
              className={
                "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors sm:flex-none " +
                (pos ? "bg-gold text-gold-foreground" : "bg-background/30 text-white ring-1 ring-white/30 hover:bg-background/50")
              }
            >
              {locating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-4 w-4" aria-hidden="true" />}
              {locating ? "Finding you..." : pos ? "Nearest first" : "Near me"}
            </button>
            <Link
              to={type === "all" ? "/map" : `/map?type=${type}`}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-background/30 px-4 text-sm font-semibold text-white ring-1 ring-white/30 hover:bg-background/50 sm:flex-none"
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              Map
            </Link>
          </div>
        </div>
        {posError && <p className="mt-2 text-sm text-white" role="alert">{posError}</p>}
      </PageHeader>

      {/* The kinds stay on screen while scrolling; categories scroll away, so on a
          phone the list keeps most of the screen. On a phone held sideways neither stays. */}
      <div className={cn("sticky top-16 z-30 bg-background/95 backdrop-blur [@media(max-height:500px)]:static", (type === "all" || typeEmpty) && "border-b border-border")}>
        <div className="container py-2.5">
          <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="What to show">
            {(["all", "event", "place", "item"] as const).map((t) => (
              <Chip key={t} active={type === t} onClick={() => set({ type: t === "all" ? null : t, cat: null, when: null })}>
                {t === "all" ? "All" : TYPES[t].plural}
              </Chip>
            ))}
            {type === "event" && !typeEmpty && <span className="mx-1 w-px shrink-0 bg-border" aria-hidden="true" />}
            {type === "event" && !typeEmpty &&
              WHENS.map(([v, label]) => (
                <Chip key={v} active={when === v} onClick={() => set({ when: when === v ? null : v })}>{label}</Chip>
              ))}
          </div>
        </div>
      </div>
      {type !== "all" && !typeEmpty && (
        <div className="border-b border-border pb-3">
          <div className="container">
            <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="Category">
              {CATEGORIES[type].map((c) => {
                const Icon = CATEGORY_ICON[c];
                return (
                  <Chip key={c} active={cat === c} onClick={() => set({ cat: cat === c ? null : c })}>
                    {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
                    {c}
                  </Chip>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="container py-6 md:py-8">
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true">
            {Array.from({ length: 4 }, (_, i) => <ListingCardSkeleton key={i} />)}
          </div>
        ) : error ? (
          <LoadError title="Listings didn't load" message={error} onRetry={reload} />
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {results.length > 0 && `${results.length} ${results.length === 1 ? "result" : "results"}${pos ? ", nearest first" : ""}`}
              </p>
              {filtersOn && (
                <button type="button" onClick={() => set({ cat: null, q: null, when: null })} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-gold hover:underline">
                  <X className="h-4 w-4" aria-hidden="true" />
                  Clear filters
                </button>
              )}
            </div>
            {results.length ? (
              wide ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {results.map((l) => <ListingCard key={l.id} listing={l} pos={pos} />)}
                </div>
              ) : (
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
                  {results.map((l) => (
                    <li key={l.id}>
                      <ListingRow l={l} pos={pos} to={`/listing/${encodeURIComponent(l.id)}`} />
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <EmptyState
                level={2}
                icon={EmptyIcon}
                title={
                  filtersOn
                    ? `Nothing matches${cat ? ` in ${cat}` : ""}${q ? ` for "${q}"` : ""}`
                    : type === "event" ? "No upcoming events listed yet"
                    : type === "item" ? "Nothing for sale yet"
                    : "Nothing listed here yet"
                }
                action={
                  <>
                    {elsewhere > 0 && (
                      <Button variant="gold" onClick={() => set({ type: null, cat: null, when: null })}>
                        See {elsewhere} {elsewhere === 1 ? "result" : "results"} in everything
                      </Button>
                    )}
                    {filtersOn && <Button variant="outline" onClick={() => set({ cat: null, q: null, when: null })}>Clear filters</Button>}
                    <Button asChild variant={elsewhere ? "outline" : "gold"}>
                      <Link to={`/post${type !== "all" ? `?type=${type}` : ""}`}>
                        {type === "event" ? "Post an event" : type === "item" ? "List something to sell" : type === "place" ? "Add your place" : "Post a listing"}
                      </Link>
                    </Button>
                  </>
                }
              >
                {filtersOn
                  ? "Try another word or category. If you run something that belongs here, you can post it for free."
                  : "Epiphany is new and listings are being added. If you run something that belongs here, post it for free and it goes live once it passes the automatic check."}
              </EmptyState>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
