import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PlusCircle } from "lucide-react";
import { FeaturedCarousel } from "@/components/FeaturedCarousel";
import { LoadError } from "@/components/LoadError";
import { ListingCard, ListingCardSkeleton } from "@/components/ListingCard";
import { Button } from "@/components/ui/button";
import { usePosition, useStoreQuery } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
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
          <Link to={all.to} className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-gold hover:underline">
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

const INVITE: Record<ListingType, { text: string; action: string }> = {
  event: { text: "No upcoming events listed yet. Running one? Post it for free.", action: "Post an event" },
  place: { text: "No places listed yet. Run a restaurant, gallery or hotel? Add it for free.", action: "Add your place" },
  item: { text: "Nothing for sale yet. Makers and sellers can list for free.", action: "List something" },
};

/** One slim line in place of an empty row (signed in), or once after the rows (signed out). */
function InviteStrip({ icon: Icon = PlusCircle, title, text, to, action }: { icon?: typeof PlusCircle; title?: string; text: string; to: string; action: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center">
      <p className="flex min-w-0 flex-1 items-start gap-3 text-sm">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden="true" />
        <span>
          {title && <span className="font-semibold">{title}: </span>}
          <span className="text-muted-foreground">{text}</span>
        </span>
      </p>
      <Button asChild variant="outline" className="shrink-0">
        <Link to={to}>{action}</Link>
      </Button>
    </div>
  );
}

/**
 * The home page body, built from the homepage sections admins set
 * (Admin > Homepage): the carousel first, then the rows in the admin's order.
 * A listing shows once: the carousel claims its listings first, and automatic
 * rows skip anything already shown (hand-picked rows keep theirs).
 *
 * Empty automatic rows of a whole type: on the signed-in home ("home") a
 * one-line invite takes the row's slot; on the visitor landing ("landing")
 * they are left out and one slim "post for free" strip follows the last row.
 * `afterHero` (bookings, saved places) goes straight under the carousel.
 */
export function DiscoverRows({ variant = "landing", afterHero }: { variant?: "landing" | "home"; afterHero?: ReactNode }) {
  const { pos } = usePosition();
  const listings = useStoreQuery(() => listListings(), []);
  const sections = useStoreQuery(() => homeSections().catch(() => DEFAULT_HOME_SECTIONS), []);
  const needsPopularity = !!sections.data?.some((s) => s.mode === "auto" && s.autoSort === "popular");
  const popularity = useStoreQuery(() => (needsPopularity ? listingPopularity().catch(() => ({})) : Promise.resolve({})), [needsPopularity]);
  const loading = listings.loading || sections.loading || (needsPopularity && popularity.loading);
  const { data, error, reload } = listings;

  if (loading) {
    return (
      <div className="space-y-12">
        {afterHero}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => <ListingCardSkeleton key={i} />)}
        </div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="space-y-12">
        {afterHero}
        <LoadError title="Listings didn't load" message={error} onRetry={reload} />
      </div>
    );
  }

  const pop = popularity.data ?? {};
  const list = (sections.data ?? DEFAULT_HOME_SECTIONS).filter((s) => s.enabled).sort((a, b) => a.position - b.position);
  const seen = new Set<string>();
  // All of a section's listings before the per-row limit, so skipping repeats doesn't leave a row short.
  const full = (s: HomeSection) => sectionListings(s.mode === "auto" ? { ...s, maxItems: 10_000 } : s, data, pop, pos);
  const take = (s: HomeSection) => {
    const all = full(s);
    const shown = (s.mode === "auto" ? all.filter((l) => !seen.has(l.id)) : all).slice(0, s.maxItems);
    shown.forEach((l) => seen.add(l.id));
    return { s, shown, hadAny: all.length > 0 };
  };
  // One carousel at the top: the first featured section with something to show. Any other featured section shows as a row.
  const heroSection = list.find((s) => s.kind === "featured" && full(s).length > 0) ?? null;
  const hero = heroSection ? take(heroSection) : null;
  const rows = list.filter((s) => s !== heroSection).map(take);

  // Empty automatic rows of one whole type invite operators to post (one invite per type).
  const invited = new Set<ListingType>();
  const isInvite = (r: (typeof rows)[number]) => r.shown.length === 0 && !r.hadAny && r.s.mode === "auto" && !!r.s.autoType && !r.s.autoCategory;
  const anyEmpty = rows.some(isInvite);

  return (
    <div className="space-y-12">
      {hero && <FeaturedCarousel section={hero.s} items={hero.shown} />}
      {afterHero}
      {rows.map((r) => {
        if (r.shown.length > 0) return <Row key={r.s.id} section={r.s} shown={r.shown} pos={pos} />;
        if (variant !== "home" || !isInvite(r) || invited.has(r.s.autoType!)) return null;
        const type = r.s.autoType!;
        invited.add(type);
        return <InviteStrip key={r.s.id} icon={TYPES[type].icon} title={r.s.title} text={INVITE[type].text} to={`/post?type=${type}`} action={INVITE[type].action} />;
      })}
      {variant === "landing" && anyEmpty && <InviteStrip text="Run events or sell crafts? Post for free." to="/post" action="Post a listing" />}
    </div>
  );
}
