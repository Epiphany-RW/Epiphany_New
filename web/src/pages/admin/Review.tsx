import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, ClipboardCheck, ExternalLink, ImageOff, Loader2, MapPin, Pencil, Ticket, Wallet, XCircle } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { ListingImage } from "@/components/ListingImage";
import { Button } from "@/components/ui/button";
import { useStoreQuery } from "@/hooks/use-store";
import { bookingHost, bookingLinkOf } from "@/lib/booking";
import { checkListing } from "@/lib/check";
import { TYPES } from "@/lib/constants";
import { fmtLongDay, fmtPrice, fmtStart, fmtWhen } from "@/lib/format";
import { listListings, reviewListing } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { MODERATION_DOWN } from "@/lib/store-core";
import { AdminPage } from "./AdminShell";
import { RejectDialog } from "./RejectDialog";

export default function Review() {
  const all = useStoreQuery(() => listListings({ includeHidden: true }), []);
  const pending = (all.data ?? []).filter((l) => l.status === "pending");
  return (
    <AdminPage title="Waiting for review" subtitle="Only what the AI check flagged, or couldn't check, waits here. Read its reasons, then approve or reject. Approve works once the rules pass.">
      {all.loading ? (
        <Loader2 className="h-6 w-6 animate-spin text-gold" aria-label="Loading" />
      ) : all.error ? (
        <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-200" role="alert">{all.error}</p>
      ) : pending.length ? (
        <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {pending.map((l) => <ReviewCard key={l.id} listing={l} />)}
        </ul>
      ) : (
        <EmptyState icon={ClipboardCheck} title="Nothing waiting for review">
          Scraped listings land here when something is unclear: a missing photo, an unsure date, or a failed check. Manual imports always wait here.
        </EmptyState>
      )}
    </AdminPage>
  );
}

/** One pending item: what it is, where it came from, what the check says, and approve / reject. */
function ReviewCard({ listing: l }: { listing: Listing }) {
  const [busy, setBusy] = useState<"approve" | null>(null);
  const [blocked, setBlocked] = useState(false);
  const check = checkListing(l);
  const fixesId = `fixes-${l.id}`;

  const approve = async () => {
    if (!check.pass) {
      setBlocked(true);
      toast.error("Not approved", { description: "It doesn't pass the check yet. See the fixes on the card." });
      document.getElementById(fixesId)?.focus();
      return;
    }
    setBusy("approve");
    try {
      await reviewListing(l.id, true);
      toast.success(`Approved "${l.title}"`, { description: "It's live now." });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };
  const [rejecting, setRejecting] = useState(false);
  const reject = async (fixes: string[]) => {
    await reviewListing(l.id, false, fixes);
    toast(`Rejected "${l.title}"`, { description: "The operator sees your reasons and can fix it." });
  };

  return (
    <li className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row">
      {l.image ? (
        <ListingImage listing={l} className="aspect-[4/3] w-full shrink-0 rounded-lg sm:w-36" alt="" sizes="144px" />
      ) : (
        <div className="flex h-12 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-muted p-2 text-center text-xs text-muted-foreground sm:aspect-[4/3] sm:h-auto sm:w-36 sm:flex-col sm:gap-1">
          <ImageOff className="h-5 w-5" aria-hidden="true" />
          No photo yet
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <p className="text-xs text-muted-foreground">{TYPES[l.type]?.label}, {l.category || "no category"}</p>
          <h3 className="font-semibold leading-snug">
            <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`} className="hover:text-gold hover:underline">{l.title || "Untitled"}</Link>
          </h3>
        </div>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {l.type === "event" && l.date && (
            <li className="flex items-center gap-2"><CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />{l.endsAt ? fmtWhen(l) : `${fmtLongDay(l.date)}, ${fmtStart(l.date)}`}</li>
          )}
          {l.location?.name && <li className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{l.location.name}</span></li>}
          {l.type !== "place" && (
            <li className="flex items-center gap-2"><Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />{l.price == null ? "Price TBA" : fmtPrice(l.price)}</li>
          )}
          {l.sourceUrl && (
            <li className="flex items-center gap-2">
              <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              <a href={l.sourceUrl} target="_blank" rel="noopener noreferrer" className="truncate text-gold hover:underline">{l.sourceName || "Source"}</a>
            </li>
          )}
          {(bookingLinkOf(l) || l.bookingNote) && (
            <li className="flex items-start gap-2">
              <Ticket className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                {bookingLinkOf(l) ? (
                  <>Books on <a href={bookingLinkOf(l)!} target="_blank" rel="noopener noreferrer" className="text-gold hover:underline">{bookingHost(l.bookingUrl)}</a>{l.bookingNote ? `. ${l.bookingNote}` : ""}</>
                ) : (
                  l.bookingNote
                )}
              </span>
            </li>
          )}
        </ul>
        {l.imageCandidate && (
          <p className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm">
            <strong>The source has a photo.</strong>{" "}
            <a href={l.imageCandidate.url} target="_blank" rel="noopener noreferrer" className="font-medium text-gold underline">See it</a> ({l.imageCandidate.owner.replace(/\.$/, "")}). Add it under "Edit and add photo" with that credit; remove it if the owner asks.
          </p>
        )}
        {!!l.flags?.length && (
          <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm">
            <p className="font-medium text-amber-100">{l.flags.length === 1 && l.flags[0] === MODERATION_DOWN ? "The AI check couldn't check this" : "The AI check flagged this"}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-50/90">{l.flags.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        )}
        {check.pass ? (
          <p className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Passes the rules</p>
        ) : (
          <div id={fixesId} tabIndex={-1} className={`rounded-lg px-3 py-2 text-sm outline-none ${blocked ? "bg-destructive/15 ring-1 ring-destructive/60" : "bg-secondary"}`} role={blocked ? "alert" : undefined}>
            <p className="font-medium">Before it can go live:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">{check.fixes.map((f) => <li key={f.text}>{f.text}</li>)}</ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`}><Pencil aria-hidden="true" /> Edit{l.image ? "" : " and add photo"}</Link>
          </Button>
          <Button type="button" variant="gold" onClick={approve} disabled={!!busy}>
            {busy === "approve" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />} Approve
          </Button>
          <Button type="button" variant="outline" className="border-destructive/60 text-red-300 hover:bg-destructive/15" onClick={() => setRejecting(true)} disabled={!!busy}>
            <XCircle aria-hidden="true" /> Reject
          </Button>
          <RejectDialog open={rejecting} onOpenChange={setRejecting} title={l.title} onReject={reject} />
        </div>
      </div>
    </li>
  );
}

