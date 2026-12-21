import { useState } from "react";
import { Link } from "react-router-dom";
import { Navigation, X } from "lucide-react";
import { toast } from "sonner";
import { directionsUrl } from "@/components/BookingPanel";
import { ListingImage } from "@/components/ListingImage";
import { track } from "@/lib/analytics";
import { Button } from "@/components/ui/button";
import { toggleSaved } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Places saved for later. Each row opens the listing; directions and remove
 * sit beside it so a visitor on the street doesn't need an extra tap.
 */
export function SavedList({ items, userId, className }: { items: Listing[]; userId: string; className?: string }) {
  const [busy, setBusy] = useState<string | null>(null);

  const remove = async (l: Listing) => {
    setBusy(l.id);
    try {
      await toggleSaved(userId, l.id);
      toast(`Removed ${l.title} from your saved list`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <ul className={cn("grid grid-cols-[minmax(0,1fr)] gap-3", className)}>
      {items.map((l) => {
        const route = directionsUrl(l);
        return (
          <li key={l.id} className="flex min-w-0 items-center gap-1 rounded-xl border border-border bg-card p-3 pr-1 sm:gap-3 sm:pr-3 hover:border-primary/60">
            <Link to={`/listing/${encodeURIComponent(l.id)}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
              <ListingImage listing={l} className="h-14 w-16 shrink-0 rounded-lg max-[359px]:h-12 max-[359px]:w-12" alt="" sizes="64px" />
              <span className="min-w-0">
                <span className="line-clamp-2 break-words font-semibold leading-snug max-[359px]:line-clamp-3">{l.title}</span>
                {l.location?.name && <span className="block truncate text-sm text-muted-foreground">{l.location.name}</span>}
              </span>
            </Link>
            {route && (
              <Button asChild variant="ghost" size="icon" className="-mr-1 shrink-0 text-gold hover:text-gold sm:mr-0">
                <a href={route} target="_blank" rel="noopener noreferrer" onClick={() => track(l.id, "directions")} aria-label={`Directions to ${l.title}`}>
                  <Navigation aria-hidden="true" />
                </a>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0 text-muted-foreground"
              onClick={() => void remove(l)}
              disabled={busy === l.id}
              aria-label={`Remove ${l.title} from saved`}
            >
              <X aria-hidden="true" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
