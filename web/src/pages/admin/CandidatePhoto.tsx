import { useId, useState } from "react";
import { Check, ExternalLink, ImageOff, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { checkListing } from "@/lib/check";
import { shrinkImage } from "@/lib/image";
import { adminImportCandidatePhoto, backendMode, PhotoImportUnavailable, saveListing } from "@/lib/store";
import type { Listing } from "@/lib/types";

type Candidate = NonNullable<Listing["imageCandidate"]>;

/**
 * The scraper's note about who owns the photo, e.g. "The New Times (Rwanda);
 * photo likely supplied by PFL. Copyrighted, do not reuse without permission."
 * name: who to credit under the photo ("The New Times"). owned: it's someone
 * else's photo (copyrighted, or credited "Courtesy").
 */
export function candidateOwner(c: Candidate): { name: string; owned: boolean } {
  const text = c.owner.trim();
  const owned = /copyright|courtesy|©|all rights reserved|do not reuse/i.test(text);
  // First sentence that isn't about the copyright, cut at ";", "(" or ", credited".
  const first = text.split(/\.\s+|\.$/).find((s) => s.trim() && !/copyright|do not reuse|permission/i.test(s)) ?? "";
  let name = first.split(/;|\(|, credited|, photo/i)[0].trim().replace(/[.,]$/, "");
  if (!name) {
    try {
      name = new URL(c.url).hostname.replace(/^www\./, "");
    } catch {
      name = "the source";
    }
  }
  return { name: name.slice(0, 120), owned };
}

/** Get the photo in this browser when the other site allows it (CORS). null when it doesn't. */
async function fetchInBrowser(url: string): Promise<File | null> {
  try {
    const res = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/") || blob.size > 8 * 1024 * 1024) return null;
    return new File([blob], "source-photo", { type: blob.type });
  } catch {
    return null; // blocked by CORS, offline, or too slow
  }
}

/**
 * The photo the source used, shown to the admin with its owner, and added to
 * the listing in one click: fetched in the browser and resized like the post
 * form when the other site allows it, otherwise copied by the admin Edge
 * Function. A listing that was waiting for a photo then waits for review.
 */
export function CandidatePhoto({ listing: l, onUnavailable, byHand = "use Add a photo" }: {
  listing: Listing;
  /** The photo can't be copied here: the page shows its manual upload instead. */
  onUnavailable?: () => void;
  /** How to add a photo by hand on this page, finishing "Save it from the source and …". */
  byHand?: string;
}) {
  const c = l.imageCandidate;
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  if (!c) return null;
  const { name, owned } = candidateOwner(c);

  const use = async () => {
    setBusy(true);
    setProblem(null);
    try {
      let image: string;
      let imageSmall: string | null = null;
      if (backendMode === "local") {
        // No storage on this device: keep the link (local mode is for trying flows).
        image = c.url;
        imageSmall = c.url;
      } else {
        const file = await fetchInBrowser(c.url);
        if (file) {
          // Same resize as the post form; saveListing uploads the result.
          image = await shrinkImage(file, 1200, 0.75);
        } else {
          image = await adminImportCandidatePhoto(l.id);
          imageSmall = image; // not resized on the server
        }
      }
      let sourceUrl = l.sourceUrl ?? "";
      if (!/^https:\/\//.test(sourceUrl)) sourceUrl = "";
      const next: Listing = {
        ...l,
        image,
        imageSmall,
        imageCandidate: null,
        // license isn't shown publicly without a licenseUrl; it records how we use it.
        photoCredit: { author: name, license: "Shown with credit; removed if the owner asks", licenseUrl: null, sourceUrl },
        // Found without a photo: now it needs a person to approve it, not straight to live.
        status: l.status === "needs_photo" ? "pending" : l.status,
      };
      const r = checkListing(next);
      next.lastFixes = r.pass ? null : r.fixes.map((f) => f.text);
      await saveListing(next);
      toast.success("Photo added", { description: l.status === "needs_photo" ? "It's waiting for review now." : r.pass ? "Check the card, then approve." : undefined });
    } catch (e) {
      if (e instanceof PhotoImportUnavailable) {
        setProblem(`Couldn't fetch this photo here. Save it from the source and ${byHand}.`);
      } else {
        setProblem(e instanceof Error ? e.message : `Couldn't fetch this photo here. Save it from the source and ${byHand}.`);
      }
      onUnavailable?.();
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () =>
    confirm({
      title: "Not use this photo?",
      body: <p>It comes off this listing for good. You can still add a photo yourself.</p>,
      confirmLabel: "Don't use it",
      success: "Photo set aside",
      onConfirm: async () => {
        await saveListing({ ...l, imageCandidate: null });
        onUnavailable?.();
      },
    });

  return (
    <section aria-labelledby={`${id}-h`} className="rounded-lg border border-border p-3">
      {dialog}
      <h4 id={`${id}-h`} className="text-sm font-medium">The source has a photo</h4>
      <div className="mt-2.5 flex flex-col gap-3 sm:flex-row sm:items-start">
        <figure className="w-full max-w-[18rem] shrink-0 sm:w-40">
          <a
            href={c.url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="block overflow-hidden rounded-md bg-muted ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2"
            aria-label={`Open the photo full size at ${name} (new tab)`}
          >
            {broken ? (
              <span className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 px-3 text-center text-xs text-muted-foreground">
                <ImageOff className="h-5 w-5" aria-hidden="true" />
                The preview didn't load. Open it at the source.
              </span>
            ) : (
              <img
                src={c.url}
                alt={`Photo from the source for ${l.title || "this listing"}`}
                referrerPolicy="no-referrer"
                loading="lazy"
                decoding="async"
                width={320}
                height={240}
                className="aspect-[4/3] h-auto w-full object-contain"
                onError={() => setBroken(true)}
              />
            )}
          </a>
          <figcaption className="mt-1.5 text-xs text-muted-foreground">Photo: {name}</figcaption>
        </figure>
        <div className="min-w-0 flex-1 space-y-2.5">
          {owned && <p className="text-xs text-muted-foreground">Owned by {name}. Remove it if they ask.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="gold" onClick={() => void use()} disabled={busy} aria-describedby={problem ? `${id}-p` : undefined}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
              {busy ? "Adding photo…" : "Use this photo"}
            </Button>
            <Button type="button" variant="ghost" onClick={dismiss} disabled={busy}>
              <X aria-hidden="true" /> Not this one
            </Button>
          </div>
          <div aria-live="polite">
            {problem && (
              <p id={`${id}-p`} className="rounded-md bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200">
                {problem}{" "}
                <a href={c.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-flex items-center gap-1 font-medium underline">
                  Open the photo<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (new tab)</span>
                </a>
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
