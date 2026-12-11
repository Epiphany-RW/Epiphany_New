import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Props {
  listing: Pick<Listing, "image" | "imageSmall" | "title">;
  className?: string;
  sizes?: string;
  eager?: boolean;
  alt?: string;
}

/** Lazy, responsive listing photo. Uses the small copy when the slot is small. */
export function ListingImage({ listing, className, sizes = "(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw", eager, alt }: Props) {
  if (!listing.image) return <div className={cn("bg-muted", className)} aria-hidden="true" />;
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
