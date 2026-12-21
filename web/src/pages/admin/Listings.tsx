import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ExternalLink, Eye, EyeOff, ImageOff, Loader2, MoreHorizontal, Pencil, PlusCircle, Search, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { ListingImage } from "@/components/ListingImage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useStoreQuery } from "@/hooks/use-store";
import { TYPES, TYPE_ORDER } from "@/lib/constants";
import { bookingHost } from "@/lib/booking";
import { fmtDateTime, fmtDay, fmtWhen } from "@/lib/format";
import { publicListingUrl } from "@/lib/site";
import { adminHomeSections, adminRemovePhoto, deleteListing, listListings, removedIds, setTakenDown } from "@/lib/store";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage } from "./AdminShell";
import { ResultCount } from "./ResultCount";
import { featuredIds, featureOnHomepage, unfeatureOnHomepage } from "./home-feature";

type Status = "live" | "pending" | "needs_photo" | "removed" | "rejected";
const STATUS_LABEL: Record<Status, string> = { live: "Live", pending: "Waiting for review", needs_photo: "Needs a photo", removed: "Taken down", rejected: "Needs fixes" };
const STATUS_CLS: Record<Status, string> = {
  live: "bg-success/15 text-primary dark:bg-success/30 dark:text-foreground hover:bg-success/15",
  pending: "bg-gold/20 text-gold hover:bg-gold/20",
  needs_photo: "bg-sky-400/15 text-sky-800 dark:text-sky-200 hover:bg-sky-400/15",
  removed: "bg-secondary text-muted-foreground hover:bg-secondary",
  rejected: "bg-destructive/20 text-red-700 dark:text-red-300 hover:bg-destructive/20",
};

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 lg:h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
      >
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
}

export default function Listings() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const all = useStoreQuery(() => Promise.all([listListings({ includeHidden: true }), removedIds()]), []);
  // Which listings are in a homepage carousel, for the filled "Featured" star. The list works without it.
  const home = useStoreQuery(() => adminHomeSections().then(featuredIds), []);
  const featured = home.data ?? new Set<string>();
  // Phones: the secondary actions for one listing, in a sheet.
  const [more, setMore] = useState<Listing | null>(null);
  // Search lives in the URL so Back from a listing keeps it.
  const q = params.get("q") ?? "";
  const setQ = (v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set("q", v);
    else next.delete("q");
    setParams(next, { replace: true });
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const type = params.get("type") ?? "";
  const status = params.get("status") ?? "";
  const source = params.get("source") ?? "";
  // From a scraper run: only listings created between these two times.
  const from = params.get("from") ?? "";
  const until = params.get("until") ?? "";
  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
    setSelected(new Set());
  };

  const [list, removed] = all.data ?? [[], []];
  const statusOf = (l: Listing): Status => (removed.includes(l.id) || (l.status as string) === "removed" ? "removed" : l.status === "live" ? "live" : l.status === "pending" ? "pending" : l.status === "needs_photo" ? "needs_photo" : "rejected");
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list
      .filter((l) => (!type || l.type === type) && (!source || l.source === source) && (!status || statusOf(l) === status))
      .filter((l) => (!from || (l.createdAt ?? "") >= from) && (!until || (l.createdAt ?? "") <= until))
      .filter((l) => !needle || `${l.title} ${l.location?.name ?? ""} ${l.category} ${l.operator?.name ?? ""} ${l.id}`.toLowerCase().includes(needle))
      .sort((a, b) => (b.updatedAt ?? b.createdAt ?? "").localeCompare(a.updatedAt ?? a.createdAt ?? ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, removed, q, type, status, source, from, until]);

  const filtered = !!(q.trim() || type || status || source || from || until);
  const clear = () => {
    const next = new URLSearchParams(params);
    for (const k of ["q", "type", "status", "source", "from", "until"]) next.delete(k);
    setParams(next, { replace: true });
    setSelected(new Set());
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOn = rows.length > 0 && rows.every((l) => selected.has(l.id));
  const chosen = rows.filter((l) => selected.has(l.id));

  const restoredAs = (st: Listing["status"] | null) =>
    st === "live" ? "It's live again." : st === "pending" ? "It's waiting for review, as it was before." : st === "needs_photo" ? "It needs a photo before it can go live." : st ? "It needs fixes before it can go live. The operator sees what to fix." : "";
  const feature = async (l: Listing) => {
    if (featured.has(l.id)) {
      confirm({
        title: `Remove "${l.title || "Untitled"}" from the homepage?`,
        body: <p>It comes out of the homepage carousel. The listing itself stays live.</p>,
        confirmLabel: "Remove from homepage",
        onConfirm: async () => {
          toast.success(await unfeatureOnHomepage(l));
        },
      });
      return;
    }
    setBusyId(l.id);
    try {
      toast.success(await featureOnHomepage(l), { action: { label: "Open Homepage", onClick: () => navigate("/admin/homepage") } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const takeDown = (l: Listing, down: boolean) =>
    confirm({
      title: down ? `Take down "${l.title || "Untitled"}"?` : `Restore "${l.title || "Untitled"}"?`,
      body: down ? (
        <p>It disappears from Epiphany straight away. The operator sees it was taken down. You can restore it later.</p>
      ) : (
        <p>It goes back to where it was before the take-down. It's only live again if it was live and still passes the check; otherwise it waits for review or for fixes.</p>
      ),
      confirmLabel: down ? "Take down" : "Restore",
      destructive: down,
      onConfirm: async () => {
        setBusyId(l.id);
        try {
          const st = await setTakenDown(l.id, down);
          if (down) toast.success(`Took down "${l.title}"`);
          else toast.success(`Restored "${l.title}"`, { description: restoredAs(st) });
        } finally {
          setBusyId(null);
        }
      },
    });
  const askDelete = (items: Listing[]) =>
    confirm({
      title: items.length === 1 ? `Delete "${items[0].title || "Untitled"}"?` : `Delete ${items.length} listings?`,
      body: (
        <>
          <p>This deletes {items.length === 1 ? "the listing" : "these listings"} for good. It can't be undone.</p>
          <p>Bookings already made keep their title and code. Saved lists drop {items.length === 1 ? "it" : "them"}. To hide something but keep it, use Take down instead.</p>
        </>
      ),
      confirmLabel: items.length === 1 ? "Delete listing" : `Delete ${items.length} listings`,
      destructive: true,
      success: items.length === 1 ? "Listing deleted" : `${items.length} listings deleted`,
      onConfirm: async () => {
        for (const l of items) await deleteListing(l.id);
        setSelected(new Set());
      },
    });
  const askRemovePhoto = (l: Listing) =>
    confirm({
      title: `Remove the photo of "${l.title || "Untitled"}"?`,
      body: <p>Use this when a photo's owner asks us to take it down. The listing is hidden and moves to "Needs a photo" until a new photo is added.</p>,
      confirmLabel: "Remove photo",
      destructive: true,
      success: "Photo removed",
      onConfirm: () => adminRemovePhoto(l.id),
    });
  const bulkTakeDown = (down: boolean) => {
    // Only live listings can be taken down and only taken-down ones restored;
    // restoring never publishes something that is waiting for review.
    const items = chosen.filter((l) => statusOf(l) === (down ? "live" : "removed"));
    if (!items.length) {
      toast(down ? "None of the selected listings are live." : "None of the selected listings are taken down.");
      return;
    }
    confirm({
      title: down ? `Take down ${items.length} listing${items.length === 1 ? "" : "s"}?` : `Restore ${items.length} listing${items.length === 1 ? "" : "s"}?`,
      body: down ? <p>They disappear from Epiphany straight away. You can restore them later.</p> : <p>Each goes back to where it was before the take-down: live only if it was live and still passes the check, otherwise waiting for review or for fixes.</p>,
      confirmLabel: down ? "Take down" : "Restore",
      destructive: down,
      success: down ? `Took down ${items.length} listing${items.length === 1 ? "" : "s"}` : `Restored ${items.length} listing${items.length === 1 ? "" : "s"}`,
      onConfirm: async () => {
        for (const l of items) await setTakenDown(l.id, down);
        setSelected(new Set());
      },
    });
  };

  return (
    <AdminPage
      title="Listings"
      subtitle="Every event, place and item, including hidden ones."
      back={from || until ? "/admin/scraper" : undefined}
      actions={<Button asChild variant="gold"><Link to="/admin/listings/new"><PlusCircle aria-hidden="true" />New listing</Link></Button>}
    >
      {dialog}
      <div className="flex flex-col gap-3 md:flex-row md:items-end">
        <label className="relative flex-1">
          <span className="sr-only">Search listings</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, place, operator or id" className="h-11 lg:h-10 pl-9" type="search" />
        </label>
        <div className="grid grid-cols-3 gap-2 md:w-auto">
          <Select label="Type" value={type} onChange={(v) => setFilter("type", v)} options={[["", "All"], ...TYPE_ORDER.map((t): [string, string] => [t, TYPES[t].plural])]} />
          <Select label="Status" value={status} onChange={(v) => setFilter("status", v)} options={[["", "All"], ...(Object.keys(STATUS_LABEL) as Status[]).map((s): [string, string] => [s, STATUS_LABEL[s]])]} />
          <Select label="Source" value={source} onChange={(v) => setFilter("source", v)} options={[["", "All"], ["admin", "Epiphany"], ["operator", "Operators"], ["scraped", "Scraper"]]} />
        </div>
      </div>

      {(from || until) && (
        <p className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
          Added during a scraper run{from && `, from ${fmtDateTime(from)}`}
          {until && ` to ${fmtDateTime(until)}`}.
          <button
            type="button"
            className="min-h-8 font-medium text-gold underline-offset-2 hover:underline"
            onClick={() => {
              const next = new URLSearchParams(params);
              next.delete("from");
              next.delete("until");
              setParams(next, { replace: true });
            }}
          >
            Show all dates
          </button>
        </p>
      )}
      <div className="mt-4 flex min-h-10 flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 text-muted-foreground">
          <Checkbox checked={allOn} onCheckedChange={(on) => setSelected(on ? new Set(rows.map((l) => l.id)) : new Set())} aria-label="Select all shown" />
          {chosen.length ? `${chosen.length} selected` : "Select all"}
        </label>
        {all.data && <ResultCount shown={rows.length} total={list.length} noun="listing" filtered={filtered} onClear={clear} />}
        {chosen.length > 0 && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => bulkTakeDown(true)}><EyeOff aria-hidden="true" />Take down</Button>
            <Button size="sm" variant="outline" onClick={() => bulkTakeDown(false)}><Eye aria-hidden="true" />Restore</Button>
            <Button size="sm" variant="outline" className="border-destructive/60 text-red-700 dark:text-red-300 hover:bg-destructive/15" onClick={() => askDelete(chosen)}><Trash2 aria-hidden="true" />Delete</Button>
          </div>
        )}
      </div>

      {home.error && <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">Couldn't check which listings are on the homepage, so the Featured stars may be missing.</p>}
      {all.loading ? (
        <Loader2 className="mt-6 h-6 w-6 animate-spin text-gold" aria-label="Loading" />
      ) : all.error ? (
        <LoadError title="Listings didn't load" message={all.error} onRetry={all.reload} className="mt-4" />
      ) : rows.length === 0 ? (
        <EmptyState title="No listings match" className="mt-4">Change the search or filters, or create a new listing.</EmptyState>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
          {rows.map((l) => {
            const st = statusOf(l);
            return (
              <li key={l.id} className={cn("flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap", selected.has(l.id) && "bg-secondary/40")}>
                <Checkbox checked={selected.has(l.id)} onCheckedChange={() => toggle(l.id)} aria-label={`Select ${l.title || "untitled listing"}`} />
                <ListingImage listing={l} className="h-12 w-16 shrink-0 rounded-md" alt="" sizes="64px" />
                <div className="min-w-0 flex-1 basis-40">
                  <Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`} className="block break-words font-medium sm:truncate hover:text-gold hover:underline">{l.title || "Untitled"}</Link>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <Badge className={STATUS_CLS[st]}>{STATUS_LABEL[st]}</Badge>
                    <span>{TYPES[l.type].label}</span>
                    <span>{l.operator?.name ?? (l.source === "scraped" ? l.sourceName || "Scraper" : "Epiphany")}</span>
                    {l.type === "event" && l.date && <span>{l.endsAt ? fmtWhen(l) : fmtDay(l.date)}</span>}
                    {!l.image && <span className="text-gold">No photo</span>}
                    {bookingHost(l.bookingUrl) && <span title={l.bookingUrl ?? undefined}>Books on {bookingHost(l.bookingUrl)}</span>}
                  </p>
                </div>
                <div className="ml-auto flex shrink-0 gap-1">
                  <Button asChild size="sm" variant="outline" className="h-11 md:h-9"><Link to={`/admin/listings/${encodeURIComponent(l.id)}/edit`}><Pencil aria-hidden="true" />Edit</Link></Button>
                  {/* Phones: everything else under "More". */}
                  <Button type="button" size="sm" variant="ghost" className="h-11 md:hidden" onClick={() => setMore(l)} aria-label={`More actions for ${l.title || "this listing"}`}>
                    <MoreHorizontal aria-hidden="true" />More
                  </Button>
                  <div className="hidden gap-1 md:flex">
                    {st === "live" && (
                      <Button asChild size="sm" variant="ghost" aria-label={`Open ${l.title} on the live site (new tab)`} title="View on the live site">
                        <a href={publicListingUrl(l.id)} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" /><span className="hidden lg:inline">View</span></a>
                      </Button>
                    )}
                    {st === "live" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className={cn(featured.has(l.id) && "text-gold hover:text-gold")}
                        onClick={() => void feature(l)}
                        disabled={busyId === l.id}
                        aria-label={featured.has(l.id) ? `${l.title} is featured on the homepage. Remove it` : `Feature ${l.title} on the homepage`}
                        aria-pressed={featured.has(l.id)}
                        title={featured.has(l.id) ? "Featured on the homepage. Click to remove" : "Feature on homepage"}
                      >
                        <Star className={cn(featured.has(l.id) && "fill-current")} aria-hidden="true" />
                        <span className={featured.has(l.id) ? "hidden lg:inline" : "hidden xl:inline"}>{featured.has(l.id) ? "Featured" : "Feature on homepage"}</span>
                      </Button>
                    )}
                    {l.image && (
                      <Button size="sm" variant="ghost" onClick={() => askRemovePhoto(l)} aria-label={`Remove the photo of ${l.title}`} title="Remove photo">
                        <ImageOff aria-hidden="true" /><span className="hidden xl:inline">Remove photo</span>
                      </Button>
                    )}
                    {(st === "live" || st === "removed") && (
                      <Button size="sm" variant="ghost" onClick={() => takeDown(l, st !== "removed")} disabled={busyId === l.id} aria-label={st === "removed" ? `Restore ${l.title}` : `Take down ${l.title}`} title={st === "removed" ? "Restore" : "Take down"}>
                        {st === "removed" ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                        <span className="hidden md:inline">{st === "removed" ? "Restore" : "Take down"}</span>
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="text-red-700 dark:text-red-300 hover:bg-destructive/15 hover:text-red-800 dark:hover:text-red-200" onClick={() => askDelete([l])} aria-label={`Delete ${l.title}`} title="Delete">
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Sheet open={!!more} onOpenChange={(o) => !o && setMore(null)}>
        <SheetContent side="bottom" className="rounded-t-2xl border-border bg-card pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:hidden">
          {more && (() => {
            const l = more;
            const st = statusOf(l);
            const close = (fn: () => void) => () => {
              setMore(null);
              fn();
            };
            const item = "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium hover:bg-secondary";
            return (
              <>
                <SheetHeader className="mb-2 pr-10 text-left">
                  <SheetTitle className="line-clamp-2">{l.title || "Untitled"}</SheetTitle>
                  <SheetDescription>{STATUS_LABEL[st]}</SheetDescription>
                </SheetHeader>
                <div className="grid gap-1">
                  {st === "live" && (
                    <a href={publicListingUrl(l.id)} target="_blank" rel="noopener noreferrer" className={item} onClick={() => setMore(null)}>
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />View on the live site
                    </a>
                  )}
                  {st === "live" && (
                    <button type="button" className={cn(item, featured.has(l.id) && "text-gold")} onClick={close(() => void feature(l))}>
                      <Star className={cn("h-4 w-4", featured.has(l.id) && "fill-current")} aria-hidden="true" />
                      {featured.has(l.id) ? "Featured: remove from homepage" : "Feature on homepage"}
                    </button>
                  )}
                  {l.image && (
                    <button type="button" className={item} onClick={close(() => askRemovePhoto(l))}>
                      <ImageOff className="h-4 w-4" aria-hidden="true" />Remove photo
                    </button>
                  )}
                  {(st === "live" || st === "removed") && (
                    <button type="button" className={item} onClick={close(() => takeDown(l, st !== "removed"))}>
                      {st === "removed" ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                      {st === "removed" ? "Restore" : "Take down"}
                    </button>
                  )}
                  <button type="button" className={cn(item, "text-red-700 dark:text-red-300")} onClick={close(() => askDelete([l]))}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />Delete
                  </button>
                </div>
              </>
            );
          })()}
        </SheetContent>
      </Sheet>
    </AdminPage>
  );
}
