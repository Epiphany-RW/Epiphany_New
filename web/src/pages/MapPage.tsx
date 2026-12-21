import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, List, Loader2, LocateFixed, Map as MapIcon, MapPin, X } from "lucide-react";
import { Chip } from "@/components/Chip";
import { Layout } from "@/components/Layout";
import { LoadError } from "@/components/LoadError";
import { ListingRow } from "@/components/ListingRow";
import { OsmMap, type OsmMapHandle } from "@/components/OsmMap";
import { Button } from "@/components/ui/button";
import { usePosition, useStoreQuery } from "@/hooks/use-store";
import { KIGALI, RWANDA, TYPES } from "@/lib/constants";
import { listListings } from "@/lib/store";
import type { Listing, ListingType } from "@/lib/types";
import { cn } from "@/lib/utils";

const hasPoint = (l: Listing): l is Listing & { location: { name: string; lat: number; lng: number } } =>
  l.location?.lat != null && l.location.lng != null;

export default function MapPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("type");
  const type: "all" | ListingType = raw === "event" || raw === "place" || raw === "item" ? raw : "all";
  const { data, loading, error: loadError, reload } = useStoreQuery(() => listListings(), []);
  const { pos, locating, error, toggle } = usePosition();
  const [selected, setSelected] = useState<string | null>(null);
  // Phones: the map or the list, one at a time (desktop shows both).
  const [view, setView] = useState<"map" | "list">("map");
  const map = useRef<OsmMapHandle>(null);

  const shown = useMemo(() => (data ?? []).filter(hasPoint).filter((l) => type === "all" || l.type === type), [data, type]);
  const sel = shown.find((l) => l.id === selected) ?? null;

  // Frame every pin when the data or the filter changes.
  useEffect(() => {
    if (shown.length) map.current?.fit(shown.map((l) => ({ lat: l.location.lat, lng: l.location.lng })), 14);
  }, [shown]);

  const setType = (t: "all" | ListingType) => {
    setSelected(null);
    setParams(t === "all" ? {} : { type: t }, { replace: true });
  };
  const select = (id: string) => {
    setSelected(id);
    const l = shown.find((x) => x.id === id);
    if (l) map.current?.flyTo({ lat: l.location.lat, lng: l.location.lng });
    document.getElementById(`map-row-${id}`)?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const nearMe = async () => {
    if (pos) {
      map.current?.flyTo(pos, 14);
      return;
    }
    const p = await toggle();
    if (p) map.current?.flyTo(p, 14);
  };

  return (
    // A bottom-nav tab, so no Back row.
    <Layout title="Map" footer={false}>
      <h1 className="sr-only">Map of listings</h1>
      <div className="flex h-[calc(100dvh-8rem-1px-env(safe-area-inset-bottom))] flex-col md:flex-row lg:h-[calc(100dvh-4rem)]">
        {/* Side panel (desktop) / filter bar (mobile). */}
        <div className="z-10 flex shrink-0 flex-col border-b border-border bg-background md:w-[380px] md:border-b-0 md:border-r">
          <div className="space-y-2 p-3 md:space-y-3 md:p-4">
            <div className="scrollbar-none -mx-3 flex gap-2 overflow-x-auto px-3 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label="What to show">
              {(["all", "event", "place", "item"] as const).map((t) => (
                <Chip key={t} active={type === t} onClick={() => setType(t)}>{t === "all" ? "All" : TYPES[t].plural}</Chip>
              ))}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="px-3" onClick={() => { setView("map"); void nearMe(); }} disabled={locating}>
                {locating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LocateFixed aria-hidden="true" />}
                Near me
              </Button>
              <Button type="button" variant="outline" className="px-3" onClick={() => { setView("map"); map.current?.flyTo(KIGALI, 13); }}>Kigali</Button>
              <Button type="button" variant="outline" className="px-3" onClick={() => { setView("map"); map.current?.flyTo(RWANDA, 8); }}>All Rwanda</Button>
            </div>
            {/* Phones: switch between the map and the list of the same results. */}
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-secondary/60 p-1 md:hidden" role="group" aria-label="Show as">
              {(["map", "list"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={cn(
                    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors",
                    view === v ? "bg-card text-foreground shadow" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v === "map" ? <MapIcon className="h-4 w-4" aria-hidden="true" /> : <List className="h-4 w-4" aria-hidden="true" />}
                  {v === "map" ? "Map" : `List (${loading ? "..." : shown.length})`}
                </button>
              ))}
            </div>
            {error && <p className="text-xs text-red-700 dark:text-red-300" role="alert">{error}</p>}
            <p className="hidden text-sm text-muted-foreground md:block" aria-live="polite">
              {loading ? "Loading..." : loadError ? "" : `${shown.length} on the map`}
            </p>
          </div>
          {loadError && <LoadError title="The map listings didn't load" message={loadError} onRetry={reload} className="mx-3 mb-3 md:mx-4" />}
          <ul className={cn("min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-4 md:block md:px-4", view === "list" ? "block" : "hidden")}>
            {shown.map((l) => (
              <li key={l.id} id={`map-row-${l.id}`}>
                {/* Desktop: pick it on the map. Phone list: open it (the map isn't on screen). */}
                <ListingRow l={l} pos={pos} active={l.id === selected} trip={false} className="hidden md:flex" onSelect={() => select(l.id)} />
                <ListingRow l={l} pos={pos} className="md:hidden" to={`/listing/${encodeURIComponent(l.id)}`} />
              </li>
            ))}
            {!loading && !loadError && !shown.length && (
              <li className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                Nothing to show here yet. <Link to={`/post${type !== "all" ? `?type=${type}` : ""}`} className="font-medium text-gold hover:underline">Post the first one</Link>.
              </li>
            )}
          </ul>
        </div>

        <div className={cn("relative min-h-0 flex-1", view === "list" && "hidden md:block")}>
          <OsmMap
            ref={map}
            className="h-full w-full"
            center={KIGALI}
            zoom={12}
            pins={shown.map((l) => ({ id: l.id, lat: l.location.lat, lng: l.location.lng, type: l.type, title: l.title }))}
            selectedId={selected}
            me={pos}
            onPin={select}
            cluster
            wheelZoom
            label="Map of events, places and shops"
          />
          <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1 rounded-lg bg-background/85 p-2 text-xs backdrop-blur" aria-hidden="true">
            {(["event", "place", "item"] as const).map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <span className={cn("h-3 w-3 rounded-full border border-white", t === "event" ? "bg-gold" : t === "place" ? "bg-primary" : "bg-black")} />
                {TYPES[t].plural}
              </span>
            ))}
          </div>

          {/* Peek card for the selected pin. */}
          {sel && (
            <div className="absolute inset-x-3 bottom-3 z-10 animate-in fade-in-0 slide-in-from-bottom-4 md:left-auto md:right-4 md:w-96">
              <div className="relative rounded-2xl border border-border bg-card p-2 shadow-2xl">
                {/* The row itself is the link, so the card stays short and the pin it belongs to stays in view above it. */}
                <ListingRow l={sel} pos={pos} trip={false} to={`/listing/${encodeURIComponent(sel.id)}`} className="border-transparent bg-transparent p-1 pr-11 hover:border-transparent" />
                <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-1 z-10 text-muted-foreground" onClick={() => setSelected(null)} aria-label="Close preview">
                  <X aria-hidden="true" />
                </Button>
                <ChevronRight className="pointer-events-none absolute bottom-4 right-4 h-5 w-5 text-gold" aria-hidden="true" />
              </div>
            </div>
          )}
          {!loading && !loadError && !shown.length && (
            <div className="absolute inset-x-3 bottom-3 z-10 rounded-2xl border border-border bg-card p-4 text-sm shadow-xl md:hidden">
              <MapPin className="mb-1 h-5 w-5 text-gold" aria-hidden="true" />
              Nothing to show here yet. <Link to={`/post${type !== "all" ? `?type=${type}` : ""}`} className="font-medium text-gold hover:underline">Post the first one</Link>.
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
