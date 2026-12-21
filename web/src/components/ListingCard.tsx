import { Link } from "react-router-dom";
import { CalendarClock, Clock, MessageCircle, Globe } from "lucide-react";
import { AddToTripButton } from "@/components/AddToTrip";
import { ListingImage } from "@/components/ListingImage";
import { isFreeEntry, needsBookingAhead } from "@/lib/booking";
import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import { fmtKm, fmtPrice, fmtWhen, isMultiDay, kigaliParts, km, MONTHS } from "@/lib/format";
import type { GeoPoint, Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Props {
  listing: Listing;
  pos?: GeoPoint | null;
  className?: string;
  /** Render without the link (live preview in the post form). */
  preview?: boolean;
  /** Hide the "Add to my trip" button (e.g. on the trip page itself). */
  noTripButton?: boolean;
  sizes?: string;
}

export function priceLabel(l: Listing): string | null {
  if (l.type === "place") return isFreeEntry(l) ? "Free entry" : l.priceRange || null;
  if (l.price === 0) return "Free";
  if (l.price != null && l.price > 0) return fmtPrice(l.price);
  if (l.type === "event") return "Price TBA";
  return null;
}

/** "ahaic.org" for a scraped listing's source page, else its source name. */
export function sourceDomain(l: Pick<Listing, "sourceUrl" | "sourceName">): string | null {
  try {
    if (l.sourceUrl) return new URL(l.sourceUrl).host.replace(/^www\./i, "");
  } catch {
    /* fall through */
  }
  return l.sourceName || null;
}

/**
 * Cost, then distance (or the neighbourhood, or "Rwanda"): what people decide
 * on, so it is always there, in text, and never blank. onPhoto: white, for
 * text over a photo.
 */
export function CostLine({ listing: l, pos, onPhoto }: { listing: Listing; pos?: GeoPoint | null; onPhoto?: boolean }) {
  const dist = pos && l.location?.lat != null && l.location.lng != null ? fmtKm(km(pos, { lat: l.location.lat, lng: l.location.lng })) : null;
  const soft = onPhoto ? "text-white/80" : "text-muted-foreground";
  return (
    <p className={cn("truncate text-[15px] font-semibold leading-tight", onPhoto ? "text-white" : "text-foreground")}>
      <span className={cn(l.price === 0 && !onPhoto && "text-primary")}>{priceLabel(l) ?? "Ask"}</span>
      <span className={cn("px-1.5", soft)} aria-hidden="true">·</span>
      <span className={cn("font-normal", soft)}>{dist ?? l.location?.name ?? "Rwanda"}</span>
    </p>
  );
}

/** A row on phones (small photo left, text right) so more than one fits a screen; photo on top from sm up. */
export function ListingCard({ listing: l, pos, className, preview, sizes = "(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 128px", noTripButton }: Props) {
  // Day and month in Kigali time, whatever the visitor's own time zone.
  const d = l.type === "event" && l.date ? kigaliParts(l.date) : null;
  const e = d && l.endsAt && isMultiDay(l) ? kigaliParts(l.endsAt) : null;
  const CatIcon = CATEGORY_ICON[l.category] ?? TYPES[l.type].icon;
  const from = !l.operator && l.source === "scraped" ? sourceDomain(l) : null;

  const body = (
    <>
      <div className="relative aspect-[4/3] overflow-hidden rounded-t-xl max-sm:w-32 max-sm:shrink-0 max-sm:rounded-none">
        <ListingImage listing={l} sizes={sizes} className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" alt="" />
        {d && (
          <div className={cn("absolute left-3 top-3 flex flex-col items-center rounded-lg bg-background/90 px-1.5 py-1 leading-none text-foreground shadow backdrop-blur", e ? "min-w-12" : "w-12")} aria-hidden="true">
            <span className="whitespace-nowrap text-lg font-bold">{d.d}{e && `–${e.d}`}</span>
            <span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">
              {MONTHS[d.m]}{e && e.m !== d.m && `–${MONTHS[e.m]}`}
            </span>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3 sm:p-4">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <CatIcon className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
          {l.category || TYPES[l.type].label}
        </p>
        <h3 className="line-clamp-2 min-h-[2.75rem] font-semibold leading-snug text-foreground">{l.title || "Untitled listing"}</h3>
        <CostLine listing={l} pos={pos} />
        <ul className="space-y-1 text-sm text-muted-foreground">
          {d && (
            <li className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {fmtWhen(l)}
            </li>
          )}
          {needsBookingAhead(l) && (
            <li className="flex items-center gap-1.5 text-gold">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Book ahead
            </li>
          )}
        </ul>
        {/* Who's behind it: the operator, or the site a scraped listing came from. Epiphany's own listings need no line. */}
        {(l.operator || from) && (
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
            {l.operator ? (
              <span className="truncate">By {l.operator.name}</span>
            ) : (
              <span className="flex min-w-0 items-center gap-1.5"><Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">From {from}</span></span>
            )}
            {l.operator?.whatsapp && (
              <span className="flex items-center gap-1 text-whatsapp" title="Replies on WhatsApp">
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">On WhatsApp</span>
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );

  const base = "group flex flex-col max-sm:flex-row overflow-hidden rounded-xl border border-border bg-card text-left transition-colors hover:border-primary/60 animate-in fade-in-0 slide-in-from-bottom-1 duration-300 motion-reduce:animate-none";
  if (preview) return <div className={cn(base, className)}>{body}</div>;
  const link = (
    <Link to={`/listing/${encodeURIComponent(l.id)}`} className={cn(base, noTripButton ? className : "w-full")}>
      {body}
    </Link>
  );
  if (noTripButton) return link;
  // The trip button sits beside the link, not inside it (a button can't live in a link). On phones it is a round icon in the photo's bottom corner, clear of the date.
  return (
    <div className={cn("relative flex", className)}>
      {link}
      <AddToTripButton listing={l} roundOnPhone className="absolute max-sm:bottom-2 max-sm:left-2 sm:right-3 sm:top-3" />
    </div>
  );
}

export function ListingCardSkeleton() {
  return (
    // Same shape as the card it stands in for, so nothing jumps when the listings arrive.
    <div className="overflow-hidden rounded-xl border border-border bg-card max-sm:flex" aria-hidden="true">
      <div className="aspect-[4/3] shimmer max-sm:min-h-32 max-sm:w-32 max-sm:shrink-0" />
      <div className="flex-1 space-y-2 p-3 sm:p-4">
        <div className="h-3 w-1/3 shimmer rounded" />
        <div className="h-4 w-4/5 shimmer rounded" />
        <div className="h-3 w-1/2 shimmer rounded" />
      </div>
    </div>
  );
}
