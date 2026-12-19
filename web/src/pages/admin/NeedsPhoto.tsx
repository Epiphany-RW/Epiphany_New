import { Link } from "react-router-dom";
import { ImageOff, ImagePlus, Loader2 } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES } from "@/lib/constants";
import { fmtWhen } from "@/lib/format";
import { listListings } from "@/lib/store";
import { AdminPage } from "./AdminShell";
import { CandidatePhoto } from "./CandidatePhoto";

/** Listings with no photo at all: from a page without an image, or after "Remove photo". Hidden until one is added. */
export default function NeedsPhoto() {
  const all = useStoreQuery(() => listListings({ includeHidden: true }), []);
  const list = (all.data ?? []).filter((l) => l.status === "needs_photo");

  return (
    <AdminPage title="Needs a photo" subtitle="The scraper found these on pages with no image, or an admin removed the photo. They stay hidden until you add one.">
      {all.loading ? (
        <Loader2 className="h-6 w-6 animate-spin text-gold" aria-label="Loading" />
      ) : all.error ? (
        <LoadError title="Listings didn't load" message={all.error} onRetry={all.reload} />
      ) : list.length === 0 ? (
        <EmptyState icon={ImagePlus} title="Every listing has a photo">When one turns up without an image, it waits here.</EmptyState>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {list.map((l) => (
            <li key={l.id} className="p-3">
              <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
                <span className="flex h-12 w-16 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><ImageOff className="h-5 w-5" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`} className="block break-words font-medium sm:truncate hover:text-gold hover:underline">{l.title || "Untitled"}</Link>
                  <p className="truncate text-sm text-muted-foreground">
                    {TYPES[l.type].label}
                    {l.type === "event" && l.date ? `, ${fmtWhen(l)}` : ""}
                    {l.sourceName ? `, from ${l.sourceName}` : l.operator ? `, ${l.operator.name}` : ""}
                  </p>
              </div>
              <Button asChild variant={l.imageCandidate ? "outline" : "gold"} className="w-full sm:w-auto">
                <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`}><ImagePlus aria-hidden="true" />Edit and add photo</Link>
              </Button>
              </div>
              {l.imageCandidate && (
                <div className="mt-3 sm:pl-[4.75rem]">
                  <CandidatePhoto listing={l} byHand="use Edit and add photo" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
