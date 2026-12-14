import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Clock, MapPin } from "lucide-react";
import { ListingImage } from "@/components/ListingImage";
import { priceLabel } from "@/components/ListingCard";
import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import { fmtWhen } from "@/lib/format";
import type { HomeSection, Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * The homepage carousel ("featured" section). Swipe or scroll on phones,
 * Previous / Next buttons everywhere. It never moves on its own, so nobody
 * loses their place and it respects reduced motion.
 */
export function FeaturedCarousel({ section, items }: { section: HomeSection; items: Listing[] }) {
  const track = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const id = `featured-${section.id}`;

  // Which slide is in view, from the scroll position (works for swipes too).
  const onScroll = useCallback(() => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    setIndex(Math.max(0, Math.min(items.length - 1, Math.round(el.scrollLeft / el.clientWidth))));
  }, [items.length]);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [onScroll]);

  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: i * el.clientWidth, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <section aria-roledescription="carousel" aria-labelledby={id}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 id={id} className="text-xl font-bold tracking-tight text-foreground md:text-2xl">{section.title}</h2>
          {section.subtitle && <p className="mt-1 text-sm text-muted-foreground">{section.subtitle}</p>}
        </div>
        {items.length > 1 && (
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
              <span className="sr-only">Showing </span>{index + 1} of {items.length}
            </span>
            <button
              type="button"
              onClick={() => go(index - 1)}
              disabled={index === 0}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground hover:border-gold disabled:opacity-40"
              aria-label="Previous"
              aria-controls={`${id}-track`}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => go(index + 1)}
              disabled={index >= items.length - 1}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground hover:border-gold disabled:opacity-40"
              aria-label="Next"
              aria-controls={`${id}-track`}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <ul id={`${id}-track`} ref={track} className="dark scrollbar-none flex snap-x snap-mandatory overflow-x-auto rounded-2xl bg-navy">
        {items.map((l, i) => {
          const Cat = CATEGORY_ICON[l.category] ?? TYPES[l.type].icon;
          const price = priceLabel(l);
          return (
            <li key={l.id} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${items.length}: ${l.title}`} className="w-full shrink-0 snap-start">
              <Link
                to={`/listing/${encodeURIComponent(l.id)}`}
                className="group relative block aspect-[4/5] overflow-hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold sm:aspect-[16/9] lg:aspect-[21/9]"
                tabIndex={i === index ? 0 : -1}
              >
                <ListingImage listing={l} eager={i === 0} sizes="(min-width: 1280px) 1216px, 100vw" className="absolute inset-0 h-full w-full transition-transform duration-700 group-hover:scale-[1.02]" alt="" />
                <div className="absolute inset-0 bg-gradient-to-t from-navy via-navy/55 to-transparent sm:bg-gradient-to-r sm:from-navy/95 sm:via-navy/60" aria-hidden="true" />
                <div className="absolute inset-x-0 bottom-0 p-5 sm:inset-y-0 sm:right-auto sm:flex sm:max-w-xl sm:flex-col sm:justify-end sm:p-8 lg:p-10">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-gold">
                    <Cat className="h-4 w-4" aria-hidden="true" />
                    {l.category || TYPES[l.type].label}
                  </p>
                  <h3 className="mt-2 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl">{l.title}</h3>
                  <ul className="mt-3 space-y-1 text-sm text-white/90">
                    {l.type === "event" && l.date && (
                      <li className="flex items-center gap-1.5"><Clock className="h-4 w-4 shrink-0" aria-hidden="true" />{fmtWhen(l)}</li>
                    )}
                    {l.location?.name && (
                      <li className="flex items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{l.location.name}</span></li>
                    )}
                  </ul>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <span className="inline-flex h-11 items-center rounded-lg bg-gold px-5 text-sm font-semibold text-gold-foreground group-hover:bg-gold/90">
                      {l.type === "event" ? "See the event" : l.type === "place" ? "See the place" : "See the item"}
                    </span>
                    {price && <span className={cn("text-sm font-semibold", l.price === 0 ? "text-emerald-300" : "text-white")}>{price}</span>}
                  </div>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
