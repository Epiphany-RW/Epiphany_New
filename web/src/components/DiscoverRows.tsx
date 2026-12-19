import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, PlusCircle } from "lucide-react";
import { AddToTripButton } from "@/components/AddToTrip";
import { FeaturedCarousel } from "@/components/FeaturedCarousel";
import { LoadError } from "@/components/LoadError";
import { CostLine, ListingCard, ListingCardSkeleton, priceLabel } from "@/components/ListingCard";
import { ListingImage } from "@/components/ListingImage";
import { Button } from "@/components/ui/button";
import { useMediaQuery, usePosition, useStoreQuery } from "@/hooks/use-store";
import { needsBookingAhead } from "@/lib/booking";
import { TYPES } from "@/lib/constants";
import { sectionListings, sectionSeeAll } from "@/lib/home";
import { DEFAULT_HOME_SECTIONS, homeSections, listingPopularity, listListings } from "@/lib/store";
import type { GeoPoint, HomeSection, Listing, ListingType } from "@/lib/types";

/** Past five, the closed cards are slivers with unreadable titles; "See all" covers the rest. */
const ACCORDION_MAX = 5;

/** Text over a photo: the scrim, then the glass panel. Shared with the hero on the landing page. */
export const photoScrim = "absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent";
/** bg-black/55 under the blur is what guarantees contrast: photos run from bright sky to dark rooms. */
export const glassPanel = "inline-flex max-w-full flex-col gap-1.5 rounded-xl border border-white/20 bg-black/55 p-3 align-bottom backdrop-blur-md";

const arrow = "inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground hover:border-gold disabled:opacity-40";

/**
 * One home section. On phones, a vertical list of row cards. From md up, an
 * accordion of photos: the open one grows and the rest give way.
 */
function Row({ section, shown, pos, openId }: { section: HomeSection; shown: Listing[]; pos: GeoPoint | null; openId?: string | null }) {
  const all = sectionSeeAll(section);
  const id = `row-${section.id}`;
  // Only one layout is in the page at a time. Hiding the other with CSS would
  // still download its photos: browsers load hidden lazy images on a reload.
  const wide = useMediaQuery("(min-width: 768px)");
  const [picked, setPicked] = useState(0);
  const last = Math.min(shown.length, ACCORDION_MAX) - 1;
  const open = Math.min(picked, last);

  // Opening a closed card removes the button that was pressed, so hand its focus to the card's link.
  const openLink = useRef<HTMLAnchorElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    openLink.current?.focus({ preventScroll: true });
  }, [open]);

  // Open the listing the hero is showing, if this row has it. Not while someone
  // is using the row: the card they are reading or about to press would move.
  const row = useRef<HTMLElement>(null);
  const linked = openId ? shown.findIndex((l) => l.id === openId) : -1;
  useEffect(() => {
    if (linked < 0 || linked > last || row.current?.matches(":hover, :focus-within")) return;
    setPicked(linked);
  }, [linked, last]);

  return (
    <section ref={row} aria-labelledby={id}>
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 id={id} className="text-xl font-bold tracking-tight md:text-2xl">{section.title}</h2>
          {section.subtitle && <p className="mt-1 text-sm text-muted-foreground">{section.subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-4">
          {all && (
            <Link to={all.to} className="inline-flex min-h-11 items-center text-sm font-medium text-gold hover:underline">
              {all.label}
            </Link>
          )}
          {wide && last > 0 && (
            <div className="flex gap-2">
              <button type="button" onClick={() => setPicked(open - 1)} disabled={open === 0} className={arrow} aria-label={`Previous in ${section.title}`} aria-controls={`${id}-cards`}>
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setPicked(open + 1)} disabled={open === last} className={arrow} aria-label={`Next in ${section.title}`} aria-controls={`${id}-cards`}>
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
      {wide ? (
        <div id={`${id}-cards`} className="flex h-[460px] gap-3">
          {shown.slice(0, ACCORDION_MAX).map((l, i) => (
            <div
              key={l.id}
              data-hero-target={openId && l.id === openId && i === open ? "" : undefined}
              style={{ flexGrow: i === open ? 3.4 : 1 }}
              className="relative min-w-0 basis-0 overflow-hidden rounded-xl border transition-[flex-grow] duration-300 [transition-timing-function:cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
            >
              <ListingImage listing={l} sizes="640px" className="absolute inset-0 h-full w-full" alt="" />
              <div className={photoScrim} aria-hidden="true" />
              {i === open ? (
                <div className="absolute inset-x-3 bottom-3 animate-in fade-in-0 duration-300">
                  <div className={glassPanel}>
                    <h3 className="truncate text-lg font-semibold leading-snug text-white">{l.title}</h3>
                    <CostLine listing={l} pos={pos} onPhoto />
                    <div className="mt-1.5 flex items-center gap-2">
                      <Link
                        ref={openLink}
                        to={`/listing/${encodeURIComponent(l.id)}`}
                        aria-label={`${needsBookingAhead(l) ? "Book ahead" : "See details"}: ${l.title}`}
                        className="inline-flex h-11 items-center whitespace-nowrap rounded-full bg-gold px-4 text-sm font-semibold text-gold-foreground hover:bg-gold/90 focus-visible:outline-white"
                      >
                        {needsBookingAhead(l) ? "Book ahead" : "See details"}
                      </Link>
                      <AddToTripButton listing={l} className="focus-visible:outline-white" />
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="absolute inset-x-0 bottom-0 animate-in break-words p-3 text-white fade-in-0 duration-300">
                    <h3 className="text-xs font-semibold leading-snug lg:text-sm">{l.title}</h3>
                    <p className="mt-1 text-xs font-medium">{priceLabel(l) ?? "Ask"}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      moveFocus.current = true;
                      setPicked(i);
                    }}
                    aria-label={`Show ${l.title}`}
                    className="absolute inset-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[hsl(var(--gold))]"
                  />
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div id={`${id}-cards`} className="grid grid-cols-1 gap-4">
          {shown.map((l) => (
            <ListingCard key={l.id} listing={l} pos={pos} sizes="(min-width: 640px) 100vw, 128px" />
          ))}
        </div>
      )}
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
 * `openId` is the listing the landing hero is showing: any row that has it opens it.
 */
export function DiscoverRows({ variant = "landing", afterHero, openId }: { variant?: "landing" | "home"; afterHero?: ReactNode; openId?: string | null }) {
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
        if (r.shown.length > 0) return <Row key={r.s.id} section={r.s} shown={r.shown} pos={pos} openId={openId} />;
        if (variant !== "home" || !isInvite(r) || invited.has(r.s.autoType!)) return null;
        const type = r.s.autoType!;
        invited.add(type);
        return <InviteStrip key={r.s.id} icon={TYPES[type].icon} title={r.s.title} text={INVITE[type].text} to={`/post?type=${type}`} action={INVITE[type].action} />;
      })}
      {variant === "landing" && anyEmpty && <InviteStrip text="Run events or sell crafts? Post for free." to="/post" action="Post a listing" />}
    </div>
  );
}
