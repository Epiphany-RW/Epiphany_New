import { Link } from "react-router-dom";
import { CalendarPlus, PackagePlus } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { ListingCard, ListingCardSkeleton } from "@/components/ListingCard";
import { Button } from "@/components/ui/button";
import { usePosition, useStoreQuery } from "@/hooks/use-store";
import { km } from "@/lib/format";
import { listListings } from "@/lib/store";
import type { Listing, ListingType } from "@/lib/types";

const ROWS: { type: ListingType; title: string; all: string }[] = [
  { type: "event", title: "Happening soon", all: "See all events" },
  { type: "place", title: "Places to go", all: "See all places" },
  { type: "item", title: "Things to buy", all: "See all items" },
];

function sortFor(list: Listing[], type: ListingType, pos: { lat: number; lng: number } | null) {
  const s = [...list];
  if (type === "event") s.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());
  else if (pos) s.sort((a, b) => km(pos, { lat: a.location?.lat ?? 0, lng: a.location?.lng ?? 0 }) - km(pos, { lat: b.location?.lat ?? 0, lng: b.location?.lng ?? 0 }));
  return s;
}

/** Hide cards that would sit alone on an unfinished last grid row; "See all" covers the rest. */
function rowFit(i: number, n: number) {
  const full = (cols: number) => (n >= cols ? Math.floor(n / cols) * cols : n);
  return [i >= full(2) && "sm:max-lg:hidden", i >= full(4) && "lg:max-xl:hidden", i >= full(5) && "xl:hidden"].filter(Boolean).join(" ");
}

function Row({ title, all, type, items, pos }: { title: string; all: string; type: ListingType; items: Listing[]; pos: { lat: number; lng: number } | null }) {
  const shown = sortFor(items, type, pos).slice(0, 10);
  return (
    <section aria-labelledby={`row-${type}`}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <h2 id={`row-${type}`} className="text-xl font-bold tracking-tight md:text-2xl">{title}</h2>
        <Link to={`/explore?type=${type}`} className="shrink-0 text-sm font-medium text-gold hover:underline">
          {all}
        </Link>
      </div>
      <div className="scrollbar-none -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4 xl:grid-cols-5">
        {shown.map((l, i) => (
          <ListingCard key={l.id} listing={l} pos={pos} className={`w-[78%] shrink-0 snap-start sm:w-auto ${rowFit(i, shown.length)}`} sizes="(min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 640px) 50vw, 80vw" />
        ))}
      </div>
    </section>
  );
}

/** Rows of live listings by type, with honest empty states that invite operators to post. */
export function DiscoverRows() {
  const { pos } = usePosition();
  const { data, loading, error, reload } = useStoreQuery(() => listListings(), []);

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => <ListingCardSkeleton key={i} />)}
      </div>
    );
  }
  if (error || !data) {
    return <LoadError title="Listings didn't load" message={error} onRetry={reload} />;
  }

  const by = (t: ListingType) => data.filter((l) => l.type === t);
  const filled = ROWS.filter((r) => by(r.type).length > 0);
  const empty = ROWS.filter((r) => by(r.type).length === 0);

  return (
    <div className="space-y-12">
      {filled.map((r) => <Row key={r.type} {...r} items={by(r.type)} pos={pos} />)}
      {empty.length > 0 && (
        <div className={empty.length > 1 ? "grid gap-4 md:grid-cols-2" : ""}>
          {empty.map((r) =>
            r.type === "event" ? (
              <section key={r.type} aria-labelledby="empty-event">
                <h2 id="empty-event" className="mb-4 text-xl font-bold tracking-tight md:text-2xl">{r.title}</h2>
                <EmptyState
                  icon={CalendarPlus}
                  title="No upcoming events listed yet"
                  action={<Button asChild variant="gold"><Link to="/post?type=event">Post an event</Link></Button>}
                >
                  Running a concert, a match, a class or a market day? Post it for free. It goes live as soon as it passes our automatic check.
                </EmptyState>
              </section>
            ) : r.type === "item" ? (
              <section key={r.type} aria-labelledby="empty-item">
                <h2 id="empty-item" className="mb-4 text-xl font-bold tracking-tight md:text-2xl">{r.title}</h2>
                <EmptyState
                  icon={PackagePlus}
                  title="Nothing for sale yet"
                  action={<Button asChild variant="gold"><Link to="/post?type=item">List something to sell</Link></Button>}
                >
                  Makers and sellers can list crafts, clothes, coffee and more for free. Buyers order here and pay you directly.
                </EmptyState>
              </section>
            ) : (
              <section key={r.type} aria-labelledby="empty-place">
                <h2 id="empty-place" className="mb-4 text-xl font-bold tracking-tight md:text-2xl">{r.title}</h2>
                <EmptyState
                  title="No places listed yet"
                  action={<Button asChild variant="gold"><Link to="/post?type=place">Add your place</Link></Button>}
                >
                  Run a restaurant, gallery, hotel or park? Add it so visitors can find you.
                </EmptyState>
              </section>
            ),
          )}
        </div>
      )}
    </div>
  );
}
