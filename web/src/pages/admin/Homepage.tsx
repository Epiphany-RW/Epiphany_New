import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ExternalLink, GalleryHorizontal, LayoutTemplate, Loader2, Pencil, Plus, Rows3, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { ListingImage } from "@/components/ListingImage";
import { LoadError } from "@/components/LoadError";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useStoreQuery } from "@/hooks/use-store";
import { CATEGORIES, TYPES, TYPE_ORDER } from "@/lib/constants";
import { fmtDay } from "@/lib/format";
import { PUBLIC_SITE_URL } from "@/lib/site";
import { adminDeleteHomeSection, adminHomeSections, adminReorderHomeSections, adminSaveHomeSection, listListings } from "@/lib/store";
import { sectionListings } from "@/lib/home";
import { HOME_PICK_MAX, isPastEvent } from "@/lib/store-core";
import type { HomeSection, HomeSort, Listing, ListingType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage } from "./AdminShell";

/** The "soonest" order means different things per type: events by date, places and items nearest the visitor. */
function sortLabel(sort: HomeSort, type: ListingType | null): string {
  if (sort === "newest") return "Newest first";
  if (sort === "popular") return "Most viewed";
  if (type === "event") return "Soonest first";
  if (type) return "Nearest first";
  return "Soonest events, then nearest";
}
function sortHelp(sort: HomeSort, type: ListingType | null): string {
  if (sort === "newest") return "Most recently added first.";
  if (sort === "popular") return "Most viewed in the last 30 days. Ties go to the newest.";
  if (type === "event") return "Events by start date; ended events never show.";
  if (type) return "Nearest the visitor first when they share their location; otherwise the usual order.";
  return "Events by start date first, then places and items nearest the visitor.";
}

function describe(s: HomeSection): string {
  const what = s.kind === "featured" ? "Carousel" : "Row";
  if (s.mode === "pick") return `${what}, hand-picked: ${s.listingIds.length} ${s.listingIds.length === 1 ? "listing" : "listings"}`;
  const type = s.autoType ? TYPES[s.autoType].plural.toLowerCase() : "all listings";
  return `${what}, automatic: ${type}${s.autoCategory ? ` in ${s.autoCategory}` : ""}, ${sortLabel(s.autoSort, s.autoType).toLowerCase()}, up to ${s.maxItems}`;
}

/** Only one carousel shows. Returns the other enabled carousel that blocks turning this one on, if any. */
const otherCarousel = (s: HomeSection, all: HomeSection[]) => (s.kind === "featured" ? all.find((x) => x.id !== s.id && x.kind === "featured" && x.enabled) ?? null : null);

export default function Homepage() {
  const q = useStoreQuery(() => adminHomeSections(), []);
  // What visitors can see, to say which sections are empty for them right now. The list works without it.
  const listings = useStoreQuery(() => listListings(), []);
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = useState<{ section: HomeSection; isNew: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const sections = useMemo(() => [...(q.data ?? [])].sort((a, b) => a.position - b.position), [q.data]);

  const run = async (id: string, fn: () => Promise<void>, ok?: string) => {
    setBusy(id);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const move = (i: number, by: -1 | 1) => {
    const ids = sections.map((s) => s.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    void run(sections[i].id, () => adminReorderHomeSections(ids));
  };

  const toggle = (s: HomeSection, on: boolean) => {
    const blocker = on ? otherCarousel(s, sections) : null;
    if (blocker) {
      toast.error(`Only one carousel can be on. Switch off "${blocker.title}" first.`);
      return;
    }
    void run(s.id, () => adminSaveHomeSection({ ...s, enabled: on }, false), on ? `"${s.title}" is on the home page` : `"${s.title}" is hidden`);
  };

  const add = () =>
    setEditing({
      isNew: true,
      section: { id: crypto.randomUUID(), position: sections.length, enabled: true, kind: "row", title: "", subtitle: null, mode: "auto", listingIds: [], autoType: "event", autoCategory: null, autoSort: "soonest", maxItems: 10 },
    });

  return (
    <AdminPage
      title="Homepage"
      subtitle="What visitors see on the home page, top to bottom. Changes go live straight away. A carousel always shows first; only live listings and events that haven't ended ever appear."
      actions={
        <>
          <Button asChild variant="outline" size="sm" className="min-h-11">
            <a href={`${PUBLIC_SITE_URL}/`} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />Preview on the live site</a>
          </Button>
          <Button type="button" variant="gold" size="sm" className="min-h-11" onClick={add} disabled={q.loading || !!q.error}><Plus aria-hidden="true" />Add a section</Button>
        </>
      }
    >
      {dialog}
      {editing && <SectionEditor key={editing.section.id} {...editing} all={sections} onClose={() => setEditing(null)} />}
      {q.loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading sections">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-card" />)}</div>
      ) : q.error ? (
        <LoadError title="The homepage sections didn't load" message={q.error} onRetry={q.reload} />
      ) : sections.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title="No sections" action={<Button variant="gold" onClick={add}><Plus aria-hidden="true" />Add a section</Button>}>
          The home page shows the original three rows (events, places, things to buy) until you add one.
        </EmptyState>
      ) : (
        <ol className="space-y-3">
          {sections.map((s, i) => {
            const Icon = s.kind === "featured" ? GalleryHorizontal : Rows3;
            const switchId = `on-${s.id}`;
            return (
              <li key={s.id} className={cn("flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 sm:flex-nowrap sm:gap-4 sm:p-4", !s.enabled && "opacity-75")}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-sm font-bold tabular-nums" aria-hidden="true">{i + 1}</span>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="flex items-center gap-2 font-semibold">
                    <Icon className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                    <span className="truncate">{s.title}</span>
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{describe(s)}</p>
                  {listings.data && sectionListings(s, listings.data, {}, null).length === 0 && (
                    <p className="mt-1">
                      <span className="inline-flex rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">
                        {s.kind === "row" && s.mode === "auto" && s.autoType && !s.autoCategory ? "Empty now: signed-in visitors see an invite to post" : "Empty now: hidden"}
                      </span>
                    </p>
                  )}
                  {s.subtitle && <p className="mt-0.5 truncate text-xs text-muted-foreground">{s.subtitle}</p>}
                </div>
                <div className="flex w-full flex-wrap items-center justify-end gap-y-2 min-[360px]:gap-x-1 sm:ml-auto sm:w-auto sm:shrink-0">
                  <div className="mr-auto flex min-h-11 items-center gap-2 sm:mr-2">
                    <Switch id={switchId} checked={s.enabled} onCheckedChange={(on) => toggle(s, on)} disabled={busy === s.id} />
                    <Label htmlFor={switchId} className="text-sm max-[359px]:sr-only">{s.enabled ? "On" : "Off"}<span className="sr-only">: show {s.title} on the home page</span></Label>
                  </div>
                  <Button type="button" variant="ghost" size="icon" onClick={() => move(i, -1)} disabled={i === 0 || !!busy} aria-label={`Move ${s.title} up`}><ArrowUp aria-hidden="true" /></Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => move(i, 1)} disabled={i === sections.length - 1 || !!busy} aria-label={`Move ${s.title} down`}><ArrowDown aria-hidden="true" /></Button>
                  <Button type="button" variant="outline" size="sm" className="min-h-11 max-[359px]:px-2" onClick={() => setEditing({ section: s, isNew: false })}><Pencil aria-hidden="true" />Edit</Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-red-700 hover:bg-destructive/15 hover:text-red-800 dark:text-red-300 dark:hover:text-red-200"
                    aria-label={`Delete ${s.title}`}
                    onClick={() =>
                      confirm({
                        title: `Delete "${s.title}"?`,
                        body: "It comes off the home page for everyone. The listings in it aren't affected.",
                        confirmLabel: "Delete section",
                        destructive: true,
                        onConfirm: () => adminDeleteHomeSection(s.id),
                        success: "Section deleted",
                      })
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </AdminPage>
  );
}

/* ── Editor ─────────────────────────────────────────────────────────────── */

function SectionEditor({ section, isNew, all, onClose }: { section: HomeSection; isNew: boolean; all: HomeSection[]; onClose: () => void }) {
  const id = useId();
  const [s, setS] = useState<HomeSection>(section);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof HomeSection>(k: K, v: HomeSection[K]) => setS((x) => ({ ...x, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const blocker = s.enabled ? otherCarousel(s, all) : null;
    if (blocker) return setError(`Only one carousel can be on. Switch off "${blocker.title}" first, or make this a row.`);
    setBusy(true);
    try {
      await adminSaveHomeSection(s, isNew);
      toast.success(isNew ? "Section added" : "Section saved");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const radio = "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-input px-3 text-sm has-[:checked]:border-gold has-[:checked]:bg-gold/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl border-border bg-card pb-0">
        <form onSubmit={submit} className="min-w-0 space-y-5">
          <DialogHeader className="text-left">
            <DialogTitle>{isNew ? "Add a section" : `Edit "${section.title}"`}</DialogTitle>
            <DialogDescription>Saved changes show on the home page straight away.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${id}-title`}>Title</Label>
              <Input id={`${id}-title`} value={s.title} maxLength={80} required onChange={(e) => set("title", e.target.value)} placeholder="For example: This weekend in Kigali" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${id}-sub`}>Subtitle <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id={`${id}-sub`} value={s.subtitle ?? ""} maxLength={140} onChange={(e) => set("subtitle", e.target.value || null)} />
            </div>
          </div>

          <fieldset>
            <legend className="text-sm font-medium">Shown as</legend>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
              <label className={radio}><input type="radio" name={`${id}-kind`} checked={s.kind === "row"} onChange={() => set("kind", "row")} className="accent-[hsl(var(--gold))]" />A row of cards</label>
              <label className={radio}><input type="radio" name={`${id}-kind`} checked={s.kind === "featured"} onChange={() => set("kind", "featured")} className="accent-[hsl(var(--gold))]" />Carousel at the top (one at a time)</label>
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium">Listings</legend>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
              <label className={radio}><input type="radio" name={`${id}-mode`} checked={s.mode === "auto"} onChange={() => set("mode", "auto")} className="accent-[hsl(var(--gold))]" />Fill automatically</label>
              <label className={radio}><input type="radio" name={`${id}-mode`} checked={s.mode === "pick"} onChange={() => set("mode", "pick")} className="accent-[hsl(var(--gold))]" />Pick by hand</label>
            </div>
          </fieldset>

          {s.mode === "auto" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${id}-type`} label="Type">
                <select id={`${id}-type`} value={s.autoType ?? ""} onChange={(e) => setS((x) => ({ ...x, autoType: (e.target.value || null) as ListingType | null, autoCategory: null }))} className={selectCls}>
                  <option value="">Everything</option>
                  {TYPE_ORDER.map((t) => <option key={t} value={t}>{TYPES[t].plural}</option>)}
                </select>
              </Field>
              <Field id={`${id}-cat`} label="Category">
                <select id={`${id}-cat`} value={s.autoCategory ?? ""} onChange={(e) => set("autoCategory", e.target.value || null)} className={selectCls} disabled={!s.autoType}>
                  <option value="">{s.autoType ? "Any category" : "Choose a type first"}</option>
                  {s.autoType && CATEGORIES[s.autoType].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field id={`${id}-sort`} label="Order">
                <select id={`${id}-sort`} value={s.autoSort} onChange={(e) => set("autoSort", e.target.value as HomeSort)} className={selectCls} aria-describedby={`${id}-sort-help`}>
                  {(["soonest", "newest", "popular"] as HomeSort[]).map((k) => <option key={k} value={k}>{sortLabel(k, s.autoType)}</option>)}
                </select>
                <p id={`${id}-sort-help`} className="text-xs text-muted-foreground">{sortHelp(s.autoSort, s.autoType)}</p>
              </Field>
              <Field id={`${id}-max`} label={`How many (1 to ${HOME_PICK_MAX})`}>
                <Input id={`${id}-max`} type="number" inputMode="numeric" min={1} max={HOME_PICK_MAX} value={s.maxItems} onChange={(e) => set("maxItems", Math.round(Number(e.target.value)) || 1)} />
              </Field>
            </div>
          ) : (
            <Picker ids={s.listingIds} onChange={(ids) => set("listingIds", ids)} />
          )}

          <div className="flex items-center gap-2">
            <Switch id={`${id}-on`} checked={s.enabled} onCheckedChange={(on) => set("enabled", on)} />
            <Label htmlFor={`${id}-on`}>Show on the home page</Label>
          </div>

          {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
          <DialogFooter className="sticky bottom-0 -mx-6 gap-2 border-t border-border bg-card px-6 py-3 sm:gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="gold" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {isNew ? "Add section" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const selectCls = "h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-60";

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/** Why a picked listing doesn't show on the home page. */
function goneReason(l: Listing | undefined): string {
  if (!l) return "Deleted: it can't show. Remove it from the list.";
  if (l.status === "live") return l.type === "event" ? "Ended: hidden on the home page." : "Taken down: hidden on the home page.";
  const why = { pending: "Waiting for review", needs_photo: "Needs a photo", rejected: "Needs fixes" }[l.status as string] ?? "Taken down";
  return `${why}: hidden on the home page.`;
}

/** Hand-picked listings: search live listings, add, reorder, remove. */
function Picker({ ids, onChange }: { ids: string[]; onChange: (ids: string[]) => void }) {
  const id = useId();
  // Public listings to pick from; every listing (hidden ones too) to name the picked ones that don't show.
  const live = useStoreQuery(() => listListings(), []);
  const every = useStoreQuery(() => listListings({ includeHidden: true }), []);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(8);
  useEffect(() => setShown(8), [q]);
  const now = Date.now();
  const pool = (live.data ?? []).filter((l) => l.status === "live" && !isPastEvent(l, now));
  const byId = new Map([...(every.data ?? []), ...(live.data ?? [])].map((l) => [l.id, l]));
  const needle = q.trim().toLowerCase();
  const results = pool.filter((l) => !ids.includes(l.id) && (!needle || `${l.title} ${l.location?.name ?? ""} ${l.category}`.toLowerCase().includes(needle)));
  const full = ids.length >= HOME_PICK_MAX;
  const move = (i: number, by: -1 | 1) => {
    const next = [...ids];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };

  if (live.loading) return <Loader2 className="h-5 w-5 animate-spin text-gold" aria-label="Loading listings" />;
  if (live.error) return <LoadError title="Listings didn't load" message={live.error} onRetry={live.reload} />;

  return (
    <div className="space-y-4">
      <section aria-labelledby={`${id}-picked`}>
        <h3 id={`${id}-picked`} className="text-sm font-medium">Picked, in order ({ids.length} of {HOME_PICK_MAX})</h3>
        {ids.length === 0 ? (
          <p className="mt-1.5 rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">Nothing picked yet. Search below and add listings.</p>
        ) : (
          <ol className="mt-1.5 space-y-1.5">
            {ids.map((lid, i) => {
              const l = byId.get(lid);
              const gone = !l || !pool.includes(l);
              return (
                <li key={lid} className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background/50 p-2">
                  {l ? <ListingImage listing={l} sizes="48px" className="h-10 w-12 shrink-0 rounded" alt="" /> : <span className="h-10 w-12 shrink-0 rounded bg-secondary" aria-hidden="true" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{l?.title ?? (every.data ? "Deleted listing" : "Hidden listing")}</p>
                    {gone && (
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        {l || every.data ? goneReason(l) : every.loading ? "Checking why it's hidden" : "Not live. We couldn't check why, and it may still exist."}
                      </p>
                    )}
                  </div>
                  <Button type="button" variant="ghost" size="icon" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${l?.title ?? "this"} up`}><ArrowUp aria-hidden="true" /></Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => move(i, 1)} disabled={i === ids.length - 1} aria-label={`Move ${l?.title ?? "this"} down`}><ArrowDown aria-hidden="true" /></Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => onChange(ids.filter((x) => x !== lid))} aria-label={`Remove ${l?.title ?? "this"}`}><X aria-hidden="true" /></Button>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby={`${id}-find`}>
        <h3 id={`${id}-find`} className="text-sm font-medium">Add live listings</h3>
        <div className="relative mt-1.5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <label htmlFor={`${id}-q`} className="sr-only">Search live listings</label>
          <Input id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, place or category" className="pl-9" />
        </div>
        {full && <p className="mt-1.5 text-sm text-muted-foreground">That's the most a section can hold. Remove one to add another.</p>}
        {results.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">{needle ? "No live listings match." : "Every live listing is already picked."}</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {results.slice(0, shown).map((l: Listing) => (
              <li key={l.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-border p-2">
                <ListingImage listing={l} sizes="48px" className="h-10 w-12 shrink-0 rounded" alt="" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{l.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{TYPES[l.type].label}{l.type === "event" && l.date ? ` · ${fmtDay(l.date)}` : ""}{l.location?.name ? ` · ${l.location.name}` : ""}</p>
                </div>
                <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={full} onClick={() => onChange([...ids, l.id])} aria-label={`Add ${l.title}`}>
                  <Plus aria-hidden="true" />Add
                </Button>
              </li>
            ))}
          </ul>
        )}
        {results.length > shown && (
          <Button type="button" variant="ghost" size="sm" className="mt-2 min-h-11" onClick={() => setShown((n) => n + 8)}>Show more ({results.length - shown} left)</Button>
        )}
      </section>
    </div>
  );
}
