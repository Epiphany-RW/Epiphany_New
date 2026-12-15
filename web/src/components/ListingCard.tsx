import { Link } from "react-router-dom";
import { CalendarClock, Clock, MapPin, MessageCircle, Globe } from "lucide-react";
import { AddToTripButton } from "@/components/AddToTrip";
import { ListingImage } from "@/components/ListingImage";
import { needsBookingAhead } from "@/lib/booking";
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
  if (l.type === "place") return l.priceRange || null;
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

export function ListingCard({ listing: l, pos, className, preview, sizes, noTripButton }: Props) {
  // Day and month in Kigali time, whatever the visitor's own time zone.
  const d = l.type === "event" && l.date ? kigaliParts(l.date) : null;
  const e = d && l.endsAt && isMultiDay(l) ? kigaliParts(l.endsAt) : null;
  const dist = pos && l.location?.lat != null && l.location.lng != null ? fmtKm(km(pos, { lat: l.location.lat, lng: l.location.lng })) : null;
  const CatIcon = CATEGORY_ICON[l.category] ?? TYPES[l.type].icon;
  const price = priceLabel(l);
  const from = !l.operator && l.source === "scraped" ? sourceDomain(l) : null;

  const body = (
    <>
      <div className="relative aspect-[4/3] overflow-hidden rounded-t-xl">
        <ListingImage listing={l} sizes={sizes} className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" alt="" />
        {d && (
          <div className={cn("absolute left-3 top-3 flex flex-col items-center rounded-lg bg-background/90 px-1.5 py-1 leading-none text-foreground shadow backdrop-blur", e ? "min-w-12" : "w-12")} aria-hidden="true">
            <span className="whitespace-nowrap text-lg font-bold">{d.d}{e && `–${e.d}`}</span>
            <span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">
              {MONTHS[d.m]}{e && e.m !== d.m && `–${MONTHS[e.m]}`}
            </span>
          </div>
        )}
        {price && (
          <span
            className={cn(
              "absolute bottom-3 left-3 rounded-full px-2.5 py-1 text-xs font-semibold shadow",
              l.price === 0 ? "bg-success text-success-foreground" : l.price == null ? "bg-background/90 text-foreground backdrop-blur" : "bg-gold text-gold-foreground",
            )}
          >
            {l.type === "event" && l.price && l.price > 0 ? `From ${price}` : price}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <CatIcon className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
          {l.category || TYPES[l.type].label}
        </p>
        <h3 className="line-clamp-2 min-h-[2.75rem] font-semibold leading-snug text-foreground">{l.title || "Untitled listing"}</h3>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {d && (
            <li className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {fmtWhen(l)}
            </li>
          )}
          {l.location?.name && (
            <li className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{l.location.name}</span>
              {dist && <span className="shrink-0 text-foreground/80">({dist})</span>}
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

  const base = "group flex flex-col overflow-hidden rounded-xl border border-border bg-card text-left transition-colors hover:border-primary/60";
  if (preview) return <div className={cn(base, className)}>{body}</div>;
  const link = (
    <Link to={`/listing/${encodeURIComponent(l.id)}`} className={cn(base, noTripButton ? className : "w-full")}>
      {body}
    </Link>
  );
  if (noTripButton) return link;
  // The trip button sits beside the link, not inside it (a button can't live in a link).
  return (
    <div className={cn("relative flex", className)}>
      {link}
      <AddToTripButton listing={l} className="absolute right-3 top-3" />
    </div>
  );
}

export function ListingCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card" aria-hidden="true">
      <div className="aspect-[4/3] animate-pulse bg-muted" />
      <div className="space-y-2 p-4">
        <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
        <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}
