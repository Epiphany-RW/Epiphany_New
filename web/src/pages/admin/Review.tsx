import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, CalendarDays, CheckCircle2, ClipboardCheck, ExternalLink, ImageOff, ImagePlus, Loader2, Lock, MapPin, Pencil, Ticket, Wallet, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { ListingImage } from "@/components/ListingImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStoreQuery } from "@/hooks/use-store";
import { bookingHost, bookingLinkOf } from "@/lib/booking";
import { checkListing } from "@/lib/check";
import { TYPES } from "@/lib/constants";
import { fmtLongDay, fmtPrice, fmtStart, fmtWhen } from "@/lib/format";
import { shrinkImage } from "@/lib/image";
import { listListings, removedIds, reviewListing, saveListing, setTakenDown } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { isPastEvent, MODERATION_DOWN } from "@/lib/store-core";
import { AdminPage } from "./AdminShell";
import { CandidatePhoto } from "./CandidatePhoto";
import { RejectDialog } from "./RejectDialog";

export default function Review() {
  const all = useStoreQuery(() => Promise.all([listListings({ includeHidden: true }), removedIds()]), []);
  const [list, removed] = all.data ?? [[], []];
  const pending = list.filter((l) => l.status === "pending" && !removed.includes(l.id));
  return (
    <AdminPage title="Waiting for review" subtitle="Only what the AI check flagged, or couldn't check, waits here. Read its reasons, then approve or reject. Approve works once the rules pass.">
      {all.loading ? (
        <Loader2 className="h-6 w-6 animate-spin text-gold" aria-label="Loading" />
      ) : all.error ? (
        <LoadError title="Listings didn't load" message={all.error} onRetry={all.reload} />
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
  const { confirm, dialog } = useConfirm();
  // The scraper writes "Check the date..." / "Check the place..." when the AI
  // wasn't sure. Those go through the editor first, so a wrong date or venue
  // isn't published by a quick Approve.
  const unsure = [
    (l.flags ?? []).some((f) => /check the date/i.test(f)) && "date",
    (l.flags ?? []).some((f) => /check the place/i.test(f)) && "place",
  ].filter((x): x is string => !!x);
  const unsureText = unsure.join(" and ");
  const editHref = `/admin/listings/${encodeURIComponent(l.id)}/edit`;

  const [approved, setApproved] = useState(false);
  const approve = async () => {
    // The button is disabled while the check fails; this is a second guard.
    if (!check.pass) {
      setBlocked(true);
      document.getElementById(fixesId)?.focus();
      return;
    }
    setBusy("approve");
    try {
      await reviewListing(l.id, true);
      toast.success(`Approved "${l.title}"`, { description: "It's live now." });
      // Off the list straight away; the reload that follows drops it for good.
      setApproved(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };
  // Only the photo is missing (and nothing else needs checking): add it right here, then approve.
  const onlyPhoto = !check.pass && check.fixes.every((f) => f.step === "photo") && !l.flags?.length;
  // An event that's already over can't go live; archive it (taken down, kept for the record).
  const over = l.type === "event" && isPastEvent(l);
  // The source's photo couldn't be used: offer the manual upload instead.
  const [byHand, setByHand] = useState(false);
  const archive = () =>
    confirm({
      title: `Archive "${l.title || "Untitled"}"?`,
      body: <p>The event is over, so it can't go live. Archiving takes it off the review list and keeps it under Listings, Taken down.</p>,
      confirmLabel: "Archive",
      success: "Archived",
      onConfirm: () => setTakenDown(l.id, true).then(() => setApproved(true)),
    });
  const [rejecting, setRejecting] = useState(false);
  const reject = async (fixes: string[]) => {
    await reviewListing(l.id, false, fixes);
    toast(`Rejected "${l.title}"`, { description: "The operator sees your reasons and can fix it." });
  };

  if (approved) return null;
  return (
    <li className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row">
      {dialog}
      {l.image ? (
        <ListingImage listing={l} className="aspect-[4/3] w-full shrink-0 self-start rounded-lg sm:w-36" alt="" sizes="144px" />
      ) : (
        <p className="inline-flex w-fit shrink-0 items-center gap-1.5 self-start rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground sm:w-24 sm:flex-col sm:py-3 sm:text-center">
          <ImageOff className="h-4 w-4" aria-hidden="true" />
          No photo yet
        </p>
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
        {l.imageCandidate && !l.image && !over && <CandidatePhoto listing={l} onUnavailable={() => setByHand(true)} />}
        {!!l.flags?.length && (
          <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm">
            <p className="font-medium text-amber-900 dark:text-amber-100">{l.flags.length === 1 && l.flags[0] === MODERATION_DOWN ? "The AI check couldn't check this" : "Needs checking"}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-900 dark:text-amber-50/90">{l.flags.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        )}
        {check.pass ? (
          <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Passes the rules</p>
        ) : (
          <div id={fixesId} tabIndex={-1} className={`rounded-lg px-3 py-2 text-sm outline-none ${blocked ? "bg-destructive/15 ring-1 ring-destructive/60" : "bg-secondary"}`} role={blocked ? "alert" : undefined}>
            <p className="font-medium">{over ? "It can't go live:" : "Before it can go live:"}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">{check.fixes.map((f) => <li key={f.text}>{f.text}</li>)}</ul>
          </div>
        )}
        {!l.image && !over && (byHand || (onlyPhoto && !l.imageCandidate)) && <AddPhoto listing={l} lead={onlyPhoto ? undefined : "Add a photo here."} />}
        {unsure.length > 0 && (
          <p className="text-sm text-muted-foreground">Fix the {unsureText} in the editor, then approve.</p>
        )}
        <div className="flex flex-wrap gap-2 max-sm:[&>*]:grow max-sm:[&>*]:px-3">
          {over ? (
            <>
              <Button type="button" variant="gold" onClick={archive} disabled={!!busy}>
                <Archive aria-hidden="true" /> Archive (it's over)
              </Button>
              <Button asChild variant="outline">
                <Link to={editHref}><Pencil aria-hidden="true" /> Edit</Link>
              </Button>
            </>
          ) : unsure.length > 0 ? (
            <>
              <Button asChild variant="gold">
                <Link to={editHref}><Pencil aria-hidden="true" /> Fix the {unsureText}</Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!!busy || !check.pass}
                aria-describedby={check.pass ? undefined : fixesId}
                className="disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
                onClick={() =>
                  confirm({
                    title: `Approve "${l.title || "Untitled"}" as it is?`,
                    body: <p>The check wasn't sure about the {unsureText}. Only approve if you've checked it against the source. It goes live straight away.</p>,
                    confirmLabel: "Approve as it is",
                    onConfirm: approve,
                  })
                }
              >
                {busy === "approve" ? <Loader2 className="animate-spin" aria-hidden="true" /> : check.pass ? <CheckCircle2 aria-hidden="true" /> : <Lock aria-hidden="true" />} Approve as it is
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="outline">
                <Link to={editHref}><Pencil aria-hidden="true" /> Edit</Link>
              </Button>
              <Button
                type="button"
                variant="gold"
                onClick={approve}
                disabled={!!busy || !check.pass}
                aria-describedby={check.pass ? undefined : fixesId}
                className="disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
              >
                {busy === "approve" ? <Loader2 className="animate-spin" aria-hidden="true" /> : check.pass ? <CheckCircle2 aria-hidden="true" /> : <Lock aria-hidden="true" />} Approve
              </Button>
            </>
          )}
          <Button type="button" variant="outline" className="border-destructive/60 text-red-700 dark:text-red-300 hover:bg-destructive/15" onClick={() => setRejecting(true)} disabled={!!busy}>
            <XCircle aria-hidden="true" /> Reject
          </Button>
          <RejectDialog open={rejecting} onOpenChange={setRejecting} title={l.title} onReject={reject} />
        </div>
      </div>
    </li>
  );
}


/**
 * Add the missing photo without leaving the review list. Same resize as the
 * post form (shrinkImage); in Supabase mode saveListing uploads it to
 * Storage first. The listing stays waiting for review, so Approve is still
 * a separate, deliberate step.
 */
function AddPhoto({ listing: l, lead = "Only the photo is missing. Add one here, then approve." }: { listing: Listing; lead?: string }) {
  const id = useId();
  const [image, setImage] = useState<string | null>(null);
  const [credit, setCredit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    try {
      setImage(await shrinkImage(file, 1200, 0.75));
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't read that photo. Try another one.");
    }
  };
  const savePhoto = async () => {
    if (!image) return;
    setBusy(true);
    setError(null);
    try {
      const c = credit.trim();
      await saveListing({
        ...l,
        image,
        imageSmall: null,
        imageCandidate: null,
        photoCredit: c ? { author: c.slice(0, 120), license: "Used with permission", licenseUrl: null, sourceUrl: "" } : null,
      });
      toast.success("Photo added", { description: "Check the card, then approve." });
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't save the photo. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-gold/50 bg-gold/10 p-3">
      {!image ? (
        <>
          <p className="text-sm font-medium">{lead}</p>
          <Button asChild variant="gold">
            <label htmlFor={`${id}-file`} className="cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold">
              <ImagePlus aria-hidden="true" />Add a photo
              <input id={`${id}-file`} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
            </label>
          </Button>
        </>
      ) : (
        <>
          <img src={image} alt={`New photo for ${l.title}`} className="aspect-[4/3] w-full max-w-xs rounded-lg object-cover" />
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-credit`}>Photo credit (optional)</Label>
            <Input id={`${id}-credit`} value={credit} onChange={(e) => setCredit(e.target.value)} maxLength={120} placeholder={l.imageCandidate?.owner ?? "Who took it, as they asked to be credited"} />
          </div>
          <div className="flex flex-wrap gap-2 max-sm:[&>*]:grow max-sm:[&>*]:px-3">
            <Button type="button" variant="gold" onClick={() => void savePhoto()} disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}Save photo
            </Button>
            <Button type="button" variant="outline" onClick={() => setImage(null)} disabled={busy}>Choose another</Button>
          </div>
        </>
      )}
      {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
    </div>
  );
}
