import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Loader2, LocateFixed, MapPin, X } from "lucide-react";
import { Chip } from "@/components/Chip";
import { Layout } from "@/components/Layout";
import { LoadError } from "@/components/LoadError";
import { priceLabel } from "@/components/ListingCard";
import { ListingImage } from "@/components/ListingImage";
import { OsmMap, type OsmMapHandle } from "@/components/OsmMap";
import { Button } from "@/components/ui/button";
import { usePosition, useStoreQuery } from "@/hooks/use-store";
import { CATEGORY_ICON, KIGALI, RWANDA, TYPES } from "@/lib/constants";
import { fmtDay, fmtKm, fmtWhen, km } from "@/lib/format";
import { listListings } from "@/lib/store";
import type { GeoPoint, Listing, ListingType } from "@/lib/types";
import { cn } from "@/lib/utils";

const hasPoint = (l: Listing): l is Listing & { location: { name: string; lat: number; lng: number } } =>
  l.location?.lat != null && l.location.lng != null;

function Row({ l, pos, active, onSelect }: { l: Listing; pos: GeoPoint | null; active?: boolean; onSelect?: () => void }) {
  const Icon = CATEGORY_ICON[l.category] ?? TYPES[l.type].icon;
  const dist = pos && hasPoint(l) ? fmtKm(km(pos, { lat: l.location.lat, lng: l.location.lng })) : null;
  const price = priceLabel(l);
  return (
    <div className={cn("flex gap-3 rounded-xl border p-2.5 transition-colors", active ? "border-gold bg-gold/10" : "border-border bg-card hover:border-primary/60")}>
      <ListingImage listing={l} className="h-20 w-24 shrink-0 rounded-lg" sizes="96px" alt="" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5 text-gold" aria-hidden="true" />{l.category}</p>
        {onSelect ? (
          <button type="button" onClick={onSelect} className="block w-full truncate text-left font-semibold hover:underline">{l.title}</button>
        ) : (
          <p className="truncate font-semibold">{l.title}</p>
        )}
        <p className="truncate text-sm text-muted-foreground">
          {l.type === "event" && l.date ? `${l.endsAt ? fmtWhen(l) : fmtDay(l.date)}, ` : ""}
          {l.location?.name}
          {dist ? ` (${dist})` : ""}
        </p>
        {price && <p className="text-sm font-medium text-gold">{price}</p>}
      </div>
    </div>
  );
}

export default function MapPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("type");
  const type: "all" | ListingType = raw === "event" || raw === "place" || raw === "item" ? raw : "all";
  const { data, loading, error: loadError, reload } = useStoreQuery(() => listListings(), []);
  const { pos, locating, error, toggle } = usePosition();
  const [selected, setSelected] = useState<string | null>(null);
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
    document.getElementById(`map-row-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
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
    <Layout title="Map" back footer={false}>
      <h1 className="sr-only">Map of listings</h1>
      <div className="flex h-[calc(100dvh-9rem-env(safe-area-inset-bottom))] flex-col md:h-[calc(100dvh-4rem)] md:flex-row">
        {/* Side panel (desktop) / filter bar (mobile). */}
        <div className="z-10 flex shrink-0 flex-col border-b border-border bg-background md:w-[380px] md:border-b-0 md:border-r">
          <div className="space-y-3 p-3 md:p-4">
            <div className="scrollbar-none -mx-3 flex gap-2 overflow-x-auto px-3 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label="What to show">
              {(["all", "event", "place", "item"] as const).map((t) => (
                <Chip key={t} active={type === t} onClick={() => setType(t)}>{t === "all" ? "All" : TYPES[t].plural}</Chip>
              ))}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={nearMe} disabled={locating}>
                {locating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LocateFixed aria-hidden="true" />}
                Near me
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => map.current?.flyTo(KIGALI, 13)}>Kigali</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => map.current?.flyTo(RWANDA, 8)}>All Rwanda</Button>
            </div>
            {error && <p className="text-xs text-red-700 dark:text-red-300" role="alert">{error}</p>}
            <p className="hidden text-sm text-muted-foreground md:block" aria-live="polite">
              {loading ? "Loading..." : loadError ? "" : `${shown.length} on the map`}
            </p>
          </div>
          {loadError && <LoadError title="The map listings didn't load" message={loadError} onRetry={reload} className="mx-3 mb-3 md:mx-4" />}
          <ul className="hidden flex-1 space-y-2 overflow-y-auto px-4 pb-4 md:block">
            {shown.map((l) => (
              <li key={l.id} id={`map-row-${l.id}`}>
                <Row l={l} pos={pos} active={l.id === selected} onSelect={() => select(l.id)} />
              </li>
            ))}
            {!loading && !loadError && !shown.length && (
              <li className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                Nothing to show here yet. <Link to={`/post${type !== "all" ? `?type=${type}` : ""}`} className="font-medium text-gold hover:underline">Post the first one</Link>.
              </li>
            )}
          </ul>
        </div>

        <div className="relative min-h-0 flex-1">
          <OsmMap
            ref={map}
            className="h-full w-full"
            center={KIGALI}
            zoom={12}
            pins={shown.map((l) => ({ id: l.id, lat: l.location.lat, lng: l.location.lng, type: l.type, title: l.title }))}
            selectedId={selected}
            me={pos}
            onPin={select}
            wheelZoom
            label="Map of events, places and shops"
          />
          <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1 rounded-lg bg-background/85 p-2 text-xs backdrop-blur" aria-hidden="true">
            {(["event", "place", "item"] as const).map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <span className={cn("h-3 w-3 rounded-full border border-white", t === "event" ? "bg-gold" : t === "place" ? "bg-primary" : "bg-success")} />
                {TYPES[t].plural}
              </span>
            ))}
          </div>

          {/* Peek card for the selected pin. */}
          {sel && (
            <div className="absolute inset-x-3 bottom-3 z-10 animate-in fade-in-0 slide-in-from-bottom-4 md:left-auto md:right-4 md:w-96">
              <div className="relative rounded-2xl border border-border bg-card p-2 shadow-2xl">
                <Row l={sel} pos={pos} />
                <div className="mt-2 flex gap-2 px-1 pb-1">
                  <Button asChild variant="gold" className="flex-1">
                    <Link to={`/listing/${encodeURIComponent(sel.id)}`}>View details <ChevronRight aria-hidden="true" /></Link>
                  </Button>
                  <Button type="button" variant="outline" size="icon" onClick={() => setSelected(null)} aria-label="Close preview">
                    <X aria-hidden="true" />
                  </Button>
                </div>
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
