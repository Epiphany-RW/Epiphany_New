import { CATEGORY_ICON, TYPES } from "@/lib/constants";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Props {
  listing: Pick<Listing, "image" | "imageSmall" | "title"> & Partial<Pick<Listing, "type" | "category">>;
  className?: string;
  sizes?: string;
  eager?: boolean;
  alt?: string;
}

/**
 * No photo yet: a panel in the brand blue (both themes) with the category icon,
 * so a listing without a photo reads as "an event" rather than a broken image.
 * Thumbnails (slots up to 144px) show the icon only.
 */
export function ImagePlaceholder({ listing: l, className, small }: { listing: Props["listing"]; className?: string; small?: boolean }) {
  const t = l.type ? TYPES[l.type] : null;
  const Icon = (l.category && CATEGORY_ICON[l.category]) || t?.icon || null;
  return (
    <div className={cn("relative flex flex-col items-center justify-center gap-2 overflow-hidden bg-[hsl(217_77%_32%)] text-white", className)} aria-hidden="true">
      <div className="rw-pattern pointer-events-none absolute inset-0" />
      {Icon && <Icon className={cn("relative text-[hsl(var(--gold))]", small ? "h-5 w-5" : "h-10 w-10")} strokeWidth={1.75} />}
      {!small && t && <span className="relative text-xs font-medium text-white/80">{t.label}</span>}
    </div>
  );
}

/** Lazy, responsive listing photo. Uses the small copy when the slot is small. */
export function ListingImage({ listing, className, sizes = "(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw", eager, alt }: Props) {
  if (!listing.image) {
    const px = /^(\d+)px$/.exec(sizes);
    return <ImagePlaceholder listing={listing} className={className} small={!!px && Number(px[1]) <= 144} />;
  }
  const srcSet = listing.imageSmall ? `${listing.imageSmall} 640w, ${listing.image} 1200w` : undefined;
  return (
    <img
      src={listing.imageSmall && !eager ? listing.imageSmall : listing.image}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt={alt ?? listing.title}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      {...(eager ? { fetchpriority: "high" } : {})}
      className={cn("bg-muted object-cover", className)}
    />
  );
}
