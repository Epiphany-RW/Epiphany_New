import { useState, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, FileJson, Loader2, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { checkListing } from "@/lib/check";
import { listListings, saveListings } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { uid } from "@/lib/utils";
import { AdminPage } from "./AdminShell";

const EXAMPLE = `[
  {
    "type": "event",
    "category": "Music",
    "title": "Event title",
    "description": "At least 40 characters about what it is and who it is for.",
    "date": "2027-01-20T18:00:00+02:00",
    "price": 0,
    "location": { "name": "Area, Kigali", "lat": -1.95, "lng": 30.06 },
    "image": "https://...",
    "sourceName": "Where it was found",
    "sourceUrl": "https://..."
  }
]`;

export default function Import() {
  return (
    <AdminPage title="Scraper import" subtitle={<>Imported items wait in <Link to="/admin/review" className="underline">Review</Link> until you approve them.</>}>
      <ScraperImport />
    </AdminPage>
  );
}

function ScraperImport() {
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<{ title: string; pass: boolean; fixes: string[] }[] | null>(null);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) setJson(await f.text());
  };

  const run = async () => {
    setError(null);
    setRows(null);
    let items: unknown;
    try {
      items = JSON.parse(json);
    } catch {
      setError("That isn't valid JSON. Check for a missing comma or bracket.");
      return;
    }
    const arr: Partial<Listing>[] = Array.isArray(items)
      ? items
      : items && typeof items === "object" && Array.isArray((items as { listings?: unknown }).listings)
        ? (items as { listings: Partial<Listing>[] }).listings
        : [items as Partial<Listing>];
    setBusy(true);
    // Skip anything already on Epiphany from the same source page (re-running an import).
    let known = new Set<string>();
    let unchecked = false;
    try {
      known = new Set((await listListings({ includeHidden: true })).map((l) => l.sourceUrl).filter((u): u is string => !!u));
    } catch {
      unchecked = true; // import all: an admin reviews each one anyway, and is told below
    }
    const fresh = arr.filter((it) => !it.sourceUrl || !known.has(it.sourceUrl));
    const skipped = arr.length - fresh.length;
    const now = new Date().toISOString();
    const out: Listing[] = [];
    const res = fresh.map((it) => {
      const l = {
        ...it, id: uid("s"), source: "scraped", operator: null, ownerId: null, createdAt: now,
        price: it.price ?? null, image: it.image ?? null, status: "pending",
      } as Listing;
      // Never straight to live: everything waits for an admin in "Waiting for review".
      const r = checkListing(l);
      l.lastFixes = r.pass ? null : r.fixes.map((f) => f.text);
      out.push(l);
      return { title: l.title || "Untitled", pass: r.pass, fixes: l.lastFixes ?? [] };
    });
    try {
      await saveListings(out);
      setRows(res);
      toast.success(`Imported ${res.length} for review`, {
        description: `${unchecked ? "We couldn't check for ones already on Epiphany, so look out for repeats. " : ""}${skipped ? `Skipped ${skipped} already on Epiphany. ` : ""}Open "Waiting for review" to approve or reject them.`,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Paste what the scraper found, or pick its JSON file. Nothing goes live from here: every item waits in "Waiting for review", with the automatic check's result, until you approve it.
        </p>
        <div>
          <Label htmlFor="scraper-json">Scraper JSON</Label>
          <Textarea id="scraper-json" value={json} onChange={(e) => setJson(e.target.value)} rows={14} spellCheck={false} placeholder={EXAMPLE} className="mt-1.5 font-mono text-xs" />
        </div>
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <label className="cursor-pointer">
              <FileJson aria-hidden="true" /> Choose file
              <input type="file" accept=".json,application/json" className="sr-only" onChange={onFile} />
            </label>
          </Button>
          <Button type="button" variant="gold" onClick={run} disabled={!json.trim() || busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
            Import for review
          </Button>
        </div>
      </div>
      <div aria-live="polite">
        {rows && (
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={i} className="flex gap-3 rounded-xl border border-border bg-card p-3 text-sm">
                {r.pass ? <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden="true" /> : <XCircle className="h-5 w-5 shrink-0 text-red-700 dark:text-red-300" aria-hidden="true" />}
                <div>
                  <p className="font-medium">{r.title}: waiting for review{r.pass ? ", passes the check" : `, ${r.fixes.length} fix${r.fixes.length === 1 ? "" : "es"} needed`}</p>
                  {r.fixes.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">{r.fixes.map((f) => <li key={f}>{f}</li>)}</ul>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

