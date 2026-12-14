import { Link } from "react-router-dom";
import { CalendarPlus, PackagePlus } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { FeaturedCarousel } from "@/components/FeaturedCarousel";
import { LoadError } from "@/components/LoadError";
import { ListingCard, ListingCardSkeleton } from "@/components/ListingCard";
import { Button } from "@/components/ui/button";
import { usePosition, useStoreQuery } from "@/hooks/use-store";
import { sectionListings, sectionSeeAll } from "@/lib/home";
import { DEFAULT_HOME_SECTIONS, homeSections, listingPopularity, listListings } from "@/lib/store";
import type { HomeSection, Listing, ListingType } from "@/lib/types";

/** Hide cards that would sit alone on an unfinished last grid row; "See all" covers the rest. */
function rowFit(i: number, n: number) {
  const full = (cols: number) => (n >= cols ? Math.floor(n / cols) * cols : n);
  return [i >= full(2) && "sm:max-lg:hidden", i >= full(4) && "lg:max-xl:hidden", i >= full(5) && "xl:hidden"].filter(Boolean).join(" ");
}

function Row({ section, shown, pos }: { section: HomeSection; shown: Listing[]; pos: { lat: number; lng: number } | null }) {
  const all = sectionSeeAll(section);
  const id = `row-${section.id}`;
  return (
    <section aria-labelledby={id}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 id={id} className="text-xl font-bold tracking-tight md:text-2xl">{section.title}</h2>
          {section.subtitle && <p className="mt-1 text-sm text-muted-foreground">{section.subtitle}</p>}
        </div>
        {all && (
          <Link to={all.to} className="shrink-0 text-sm font-medium text-gold hover:underline">
            {all.label}
          </Link>
        )}
      </div>
      <div className="scrollbar-none -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4 xl:grid-cols-5">
        {shown.map((l, i) => (
          <ListingCard key={l.id} listing={l} pos={pos} className={`w-[78%] shrink-0 snap-start sm:w-auto ${rowFit(i, shown.length)}`} sizes="(min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 640px) 50vw, 80vw" />
        ))}
      </div>
    </section>
  );
}

/**
 * The home page body, built from the homepage sections admins set
 * (Admin > Homepage): the carousel first, then the rows in order. Before the
 * sections table exists, or if it can't be read, the original three rows show.
 * Automatic rows by type with nothing in them keep the honest empty states
 * that invite operators to post.
 */
export function DiscoverRows() {
  const { pos } = usePosition();
  const listings = useStoreQuery(() => listListings(), []);
  const sections = useStoreQuery(() => homeSections().catch(() => DEFAULT_HOME_SECTIONS), []);
  const needsPopularity = !!sections.data?.some((s) => s.mode === "auto" && s.autoSort === "popular");
  const popularity = useStoreQuery(() => (needsPopularity ? listingPopularity().catch(() => ({})) : Promise.resolve({})), [needsPopularity]);
  const loading = listings.loading || sections.loading || (needsPopularity && popularity.loading);
  const { data, error, reload } = listings;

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

  const pop = popularity.data ?? {};
  const list = (sections.data ?? DEFAULT_HOME_SECTIONS).filter((s) => s.enabled).sort((a, b) => a.position - b.position);
  // One carousel at the top: the first featured section with something to show. Any other featured section shows as a row.
  const resolved = list.map((s) => ({ s, shown: sectionListings(s, data, pop, pos) }));
  const hero = resolved.find((r) => r.s.kind === "featured" && r.shown.length > 0) ?? null;
  const rows = resolved.filter((r) => r !== hero);
  const filled = rows.filter((r) => r.shown.length > 0);
  // Empty automatic rows of one whole type invite operators to post (one invite per type).
  const emptyTypes = [...new Set(rows.filter((r) => r.shown.length === 0 && r.s.mode === "auto" && r.s.autoType && !r.s.autoCategory).map((r) => r.s.autoType!))];
  const empty = emptyTypes.map((type) => ({ type, title: rows.find((r) => r.s.autoType === type && r.shown.length === 0)!.s.title }));

  return (
    <div className="space-y-12">
      {hero && <FeaturedCarousel section={hero.s} items={hero.shown} />}
      {filled.map((r) => <Row key={r.s.id} section={r.s} shown={r.shown} pos={pos} />)}
      {empty.length > 0 && (
        <div className={empty.length > 1 ? "grid gap-4 md:grid-cols-2" : ""}>
          {empty.map((r: { type: ListingType; title: string }) =>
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
