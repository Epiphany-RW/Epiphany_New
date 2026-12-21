import { Link } from "react-router-dom";
import { AddToTripButton } from "@/components/AddToTrip";
import { priceLabel } from "@/components/ListingCard";
import { ListingImage } from "@/components/ListingImage";
import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import { fmtDay, fmtKm, fmtWhen, km } from "@/lib/format";
import type { GeoPoint, Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * A compact listing row: small photo, category, name, when and where, price.
 * Used for results on phones (Explore) and the map's list. The whole row opens
 * the listing (`to`) or selects it on the map (`onSelect`); the trip button
 * sits on top at the right.
 */
export function ListingRow({ l, pos, to, onSelect, active, trip = true, className }: { l: Listing; pos: GeoPoint | null; to?: string; onSelect?: () => void; active?: boolean; trip?: boolean; className?: string }) {
  const Icon = CATEGORY_ICON[l.category] ?? TYPES[l.type].icon;
  const dist = pos && l.location?.lat != null && l.location.lng != null ? fmtKm(km(pos, { lat: l.location.lat, lng: l.location.lng })) : null;
  const price = priceLabel(l);
  const live = l.status === "live";
  // Stretched link or button: the whole row is the target, the trip button sits above it.
  const stretch = "text-left font-semibold leading-snug after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-gold";
  return (
    <div className={cn("relative flex gap-3 rounded-xl border p-2.5 transition-colors", active ? "border-gold bg-gold/10" : "border-border bg-card hover:border-primary/60", className)}>
      <ListingImage listing={l} className="h-[88px] w-[88px] shrink-0 rounded-lg max-[359px]:h-[72px] max-[359px]:w-[72px]" sizes="88px" alt="" />
      <div className="min-w-0 flex-1 py-0.5">
        <p className="flex items-center gap-1 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5 shrink-0 text-gold" aria-hidden="true" /><span className="truncate">{l.category}</span></p>
        {to ? (
          <Link to={to} className={cn("line-clamp-2 break-words", stretch)}>{l.title}</Link>
        ) : onSelect ? (
          <button type="button" onClick={onSelect} aria-pressed={!!active} className={cn("line-clamp-2 w-full break-words", stretch)}>{l.title}</button>
        ) : (
          <p className="line-clamp-2 break-words font-semibold leading-snug">{l.title}</p>
        )}
        <p className="truncate text-sm text-muted-foreground">
          {l.type === "event" && l.date ? `${l.endsAt ? fmtWhen(l) : fmtDay(l.date)}, ` : ""}
          {l.location?.name}
          {dist ? ` (${dist})` : ""}
        </p>
        {price && <p className="text-sm font-medium text-gold">{price}</p>}
      </div>
      {trip && live && <AddToTripButton listing={l} stacked className="relative z-10 shrink-0 self-center" />}
    </div>
  );
}
