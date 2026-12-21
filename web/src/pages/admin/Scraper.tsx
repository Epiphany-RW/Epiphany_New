import { useEffect, useId, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronDown, Info, Loader2, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { LoadError } from "@/components/LoadError";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useStoreQuery } from "@/hooks/use-store";
import { fmtDateTime } from "@/lib/format";
import {
  scraperCancelRun, scraperCanRun, scraperFailRun, scraperDeleteSource, scraperRequestRun, scraperRuns, scraperSaveSettings, scraperSaveSource, scraperSettings, scraperSources,
} from "@/lib/store";
import { NO_SCRAPER_LOCAL } from "@/lib/store-core";
import type { ScrapeKind, ScrapeRun, ScrapeRunStatus, ScrapeSettings, ScrapeSource } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AdminPage } from "./AdminShell";

const STATUS: Record<ScrapeRunStatus, { label: string; cls: string }> = {
  queued: { label: "Waiting to start", cls: "bg-amber-400/20 text-amber-800 dark:text-amber-200" },
  running: { label: "Running", cls: "bg-primary/15 text-primary dark:bg-primary/30 dark:text-foreground" },
  ok: { label: "Finished", cls: "bg-success/15 text-primary dark:bg-success/30 dark:text-foreground" },
  failed: { label: "Failed", cls: "bg-destructive/25 text-red-800 dark:text-red-200" },
  cancelled: { label: "Cancelled", cls: "bg-secondary text-muted-foreground" },
};
const KINDS: [ScrapeKind, string][] = [["event", "Events"], ["place", "Places"], ["item", "Shop items"], ["mixed", "Mixed"]];
/** The "Run queued" toast says the worker starts within a minute; warn after two. */
const WORKER_GRACE = 2 * 60e3;
/** A run "running" for longer than this has almost certainly stopped (the worker restarted mid-run). */
const RUN_STUCK = 45 * 60e3;

const when = (iso: string) => fmtDateTime(iso);
const mins = (ms: number) => (ms < 60e3 ? `${Math.max(1, Math.round(ms / 1e3))} s` : ms < 3600e3 ? `${Math.round(ms / 60e3)} min` : `${(ms / 3600e3).toFixed(1)} h`);
const PROVIDERS: [string, string][] = [["groq", "Groq"], ["xai", "Grok (xAI)"], ["anthropic", "Claude (Anthropic)"]];
const providerName = (p: string) => PROVIDERS.find(([k]) => k === p)?.[1] ?? p;
const host = (u: string) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

export default function Scraper() {
  const canRun = scraperCanRun();
  const sources = useStoreQuery(() => scraperSources(), []);
  const settings = useStoreQuery(() => scraperSettings(), []);
  const runs = useStoreQuery(() => scraperRuns(), []);
  const active = runs.data?.find((r) => r.status === "queued" || r.status === "running") ?? null;

  // Poll every 5 s while a run is waiting or running and someone is looking.
  const going = !!active;
  const { refresh } = runs;
  useEffect(() => {
    if (!going) return;
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), 5000);
    return () => clearInterval(t);
  }, [going, refresh]);

  return (
    <AdminPage title="Scraper" subtitle="Reads public pages about events and places in Rwanda and turns them into listings. Run it now, change how it runs, and choose which sites it reads.">
      {!canRun && (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
          <span>
            {NO_SCRAPER_LOCAL} The sources below are the starting list the scraper reads.
          </span>
        </p>
      )}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-10">
          {runs.loading ? (
            <Loader2 className="h-5 w-5 animate-spin text-gold" aria-label="Loading" />
          ) : runs.error ? (
            <LoadError title="The scraper runs didn't load" message="We can't tell whether a run is already going. Try again before you start one." onRetry={runs.reload} />
          ) : (
            <RunControls canRun={canRun} sources={sources.data ?? []} active={active} />
          )}
          <Sources canRun={canRun} state={sources} />
          <History runs={runs} sources={sources.data ?? []} canRun={canRun} />
        </div>
        <aside className="min-w-0">
          <Settings canRun={canRun} state={settings} />
        </aside>
      </div>
    </AdminPage>
  );
}

/* ── Run now ─────────────────────────────────────────────────────────────── */
function RunControls({ canRun, sources, active }: { canRun: boolean; sources: ScrapeSource[]; active: ScrapeRun | null }) {
  const id = useId();
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  const enabled = sources.filter((s) => s.enabled);
  const run = async () => {
    setBusy(true);
    try {
      await scraperRequestRun(pick || null);
      toast.success("Run queued. It starts within a minute.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };
  const nameOf = (sid: string | null) => (sid ? sources.find((s) => s.id === sid)?.name ?? sid : "All enabled sources");
  const stale = active?.status === "queued" && Date.now() - +new Date(active.requestedAt) > WORKER_GRACE;
  const stuck = active?.status === "running" && Date.now() - +new Date(active.startedAt ?? active.requestedAt) > RUN_STUCK;

  return (
    <section aria-labelledby={`${id}-h`}>
      {dialog}
      <h2 id={`${id}-h`} className="text-lg font-semibold">Run now</h2>
      {active ? (
        <div className="mt-3 rounded-xl border border-border bg-card p-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-3">
            {active.status === "running" ? <Loader2 className="h-5 w-5 animate-spin text-sky-700 dark:text-sky-300" aria-hidden="true" /> : <span className="h-2.5 w-2.5 rounded-full bg-amber-300" aria-hidden="true" />}
            <p className="font-semibold">{STATUS[active.status].label}: {nameOf(active.sourceId)}</p>
            {active.status === "queued" && (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto"
                onClick={() =>
                  confirm({
                    title: "Cancel this run?",
                    body: <p>It hasn't started yet, so nothing has been read. You can start another one any time.</p>,
                    confirmLabel: "Cancel run",
                    cancelLabel: "Keep running",
                    destructive: true,
                    success: "Run cancelled",
                    onConfirm: () => scraperCancelRun(active.id),
                  })
                }
              >
                <X aria-hidden="true" />Cancel
              </Button>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {active.status === "running" && active.startedAt
              ? `Started ${when(active.startedAt)}, running for ${mins(Date.now() - +new Date(active.startedAt))}. ${active.pages ?? 0} pages read so far.`
              : `Asked for ${when(active.requestedAt)}${active.requestedByName ? ` by ${active.requestedByName}` : ""}. Checking every 5 seconds.`}
          </p>
          {stale && (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-100" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>The scraper worker on the server isn't running.</strong> This run has waited over 2 minutes without starting. Ask the developer to start it, or cancel this run.
              </span>
            </p>
          )}
          {stuck && (
            <div className="mt-3 flex flex-col gap-3 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-100 sm:flex-row sm:items-center" role="alert">
              <p className="flex flex-1 items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  <strong>This run looks stuck.</strong> It has been running for over 45 minutes, so the worker probably stopped part way. Mark it as failed to start a new run, and ask the developer to check the scraper worker.
                </span>
              </p>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0 border-destructive/60 text-red-800 dark:text-red-100 hover:bg-destructive/15"
                onClick={() =>
                  confirm({
                    title: "Mark this run as failed?",
                    body: <p>Listings it already added stay. Nothing else changes; you can start a new run straight away.</p>,
                    confirmLabel: "Mark as failed",
                    destructive: true,
                    success: "Run marked as failed",
                    onConfirm: () => scraperFailRun(active.id),
                  })
                }
              >
                Mark as failed
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Label htmlFor={`${id}-src`}>What to read</Label>
            <select
              id={`${id}-src`}
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              disabled={!canRun}
              className="mt-1.5 h-11 lg:h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-60"
            >
              <option value="">All enabled sources ({enabled.length})</option>
              {enabled.map((s) => <option key={s.id} value={s.id}>{s.name} ({host(s.url)})</option>)}
            </select>
          </div>
          <Button variant="gold" onClick={run} disabled={!canRun || busy} title={canRun ? undefined : NO_SCRAPER_LOCAL}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}Run scraper now
          </Button>
        </div>
      )}
    </section>
  );
}

/* ── Settings ────────────────────────────────────────────────────────────── */
function Settings({ canRun, state }: { canRun: boolean; state: { data: ScrapeSettings | null | undefined; loading: boolean; error: string | null } }) {
  const id = useId();
  const s = state.data;
  const [hours, setHours] = useState("");
  const [editingAi, setEditingAi] = useState(false);
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  // Follow the saved value, but never over something being typed.
  const [savedHours, setSavedHours] = useState("");
  const nowHours = s ? String(s.intervalHours) : "";
  if (nowHours !== savedHours) {
    setSavedHours(nowHours);
    if (hours === savedHours) setHours(nowHours);
  }
  const editAi = () => {
    if (!s) return;
    setProvider(s.provider);
    setModel(s.model);
    setEditingAi(true);
  };

  const save = async (patch: Partial<ScrapeSettings>, ok: string) => {
    setBusy(true);
    try {
      await scraperSaveSettings(patch);
      toast.success(ok);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't save.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveHours = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(hours);
    if (!Number.isInteger(n) || n < 1 || n > 168) return toast.error("Choose a whole number of hours from 1 to 168 (a week).");
    void save({ intervalHours: n }, `Runs every ${n} hour${n === 1 ? "" : "s"}`);
  };
  const off = !canRun || !s || busy;

  return (
    <section aria-labelledby={`${id}-h`} className="rounded-xl border border-border bg-card p-4 lg:sticky lg:top-32">
      <h2 id={`${id}-h`} className="text-lg font-semibold">Settings</h2>
      {state.loading ? (
        <Loader2 className="mt-3 h-5 w-5 animate-spin text-gold" aria-label="Loading" />
      ) : state.error ? (
        <p className="mt-3 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{state.error}</p>
      ) : (
        <div className="mt-4 space-y-5">
          {!s && <p className="text-sm text-muted-foreground">Settings are saved in the database. Defaults on the server: every 6 hours, Groq, good finds go live.</p>}
          <form onSubmit={saveHours}>
            <Label htmlFor={`${id}-hrs`}>Run on its own every</Label>
            <div className="mt-1.5 flex gap-2">
              <div className="relative flex-1">
                <Input id={`${id}-hrs`} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ""))} disabled={off} className="pr-16" aria-describedby={`${id}-hrs-h`} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">hours</span>
              </div>
              <Button type="submit" variant="outline" disabled={off || hours === String(s?.intervalHours)}>Save</Button>
            </div>
            <p id={`${id}-hrs-h`} className="mt-1.5 text-xs text-muted-foreground">1 to 168. Each run reads every enabled source.</p>
          </form>

          <ToggleRow
            label="Pause scheduled runs"
            hint={s?.paused ? "Paused. Only runs you start here will happen." : "Runs happen on the schedule above."}
            checked={!!s?.paused}
            disabled={off}
            onChange={(v) => save({ paused: v }, v ? "Scheduled runs paused" : "Scheduled runs back on")}
          />
          <ToggleRow
            label="Publish good finds straight away"
            hint={
              s?.autoLive
                ? "On: anything that passes the automatic check goes live without you. The rest waits in Review."
                : "Off: everything the scraper finds waits in Review until you approve it."
            }
            checked={!!s?.autoLive}
            disabled={off}
            onChange={(v) => save({ autoLive: v }, v ? "Good finds now go live straight away" : "Scraper finds now wait for review")}
          />

          <div>
            <p className="text-sm font-medium">AI that reads the pages</p>
            {editingAi ? (
              <form
                className="mt-2 space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!provider.trim() || !model.trim()) return toast.error("Fill in both the provider and the model.");
                  if (await save({ provider, model }, "AI settings saved")) setEditingAi(false);
                }}
              >
                <div>
                  <Label htmlFor={`${id}-prov`} className="text-xs">Provider</Label>
                  <select id={`${id}-prov`} value={provider} onChange={(e) => setProvider(e.target.value)} className="mt-1 h-11 lg:h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                    {PROVIDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <Label htmlFor={`${id}-model`} className="text-xs">Model</Label>
                  <Input id={`${id}-model`} value={model} onChange={(e) => setModel(e.target.value)} className="mt-1" placeholder="openai/gpt-oss-120b" />
                </div>
                <p className="text-xs text-muted-foreground">The scraper on the server needs a key for that service. Ask the developer if you switch.</p>
                <div className="flex gap-2">
                  <Button type="submit" size="sm" variant="gold" disabled={busy}>Save</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditingAi(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="min-w-0 text-sm">
                  {s ? providerName(s.provider) : "Groq"}
                  <span className="block truncate text-xs text-muted-foreground">{s?.model ?? "Set on the server"}</span>
                </p>
                <Button size="sm" variant="outline" onClick={editAi} disabled={off}><Pencil aria-hidden="true" />Edit</Button>
              </div>
            )}
          </div>
          {s?.updatedAt && <p className="text-xs text-muted-foreground">Last changed {when(s.updatedAt)}</p>}
        </div>
      )}
    </section>
  );
}

function ToggleRow({ label, hint, checked, disabled, onChange }: { label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}-h`} className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-describedby={`${id}-h`} className="mt-0.5 data-[state=checked]:bg-gold" />
    </div>
  );
}

/* ── Sources ─────────────────────────────────────────────────────────────── */
function Sources({ canRun, state }: { canRun: boolean; state: { data: ScrapeSource[] | undefined; loading: boolean; error: string | null } }) {
  const id = useId();
  const [editing, setEditing] = useState<ScrapeSource | "new" | null>(null);
  const { confirm, dialog } = useConfirm();
  const list = state.data ?? [];
  const flip = async (s: ScrapeSource, patch: Partial<ScrapeSource>, ok: string) => {
    try {
      await scraperSaveSource({ ...s, ...patch }, false);
      toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't save.");
    }
  };
  const runOne = async (s: ScrapeSource) => {
    try {
      await scraperRequestRun(s.id);
      toast.success(`Run of ${s.name} queued`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work.");
    }
  };

  return (
    <section aria-labelledby={`${id}-h`}>
      {dialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${id}-h`} className="text-lg font-semibold">Sources <span className="font-normal text-muted-foreground">({list.filter((s) => s.enabled).length} of {list.length} on)</span></h2>
        <Button size="sm" variant="outline" onClick={() => setEditing("new")} disabled={!canRun}><Plus aria-hidden="true" />Add source</Button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        With "Use this site's photos" on, listings show the site's own photo with a credit and a link back. If the owner asks, remove the photo from the listing.
      </p>
      {state.loading ? (
        <Loader2 className="mt-4 h-5 w-5 animate-spin text-gold" aria-label="Loading" />
      ) : state.error ? (
        <p className="mt-3 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{state.error}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
          {list.map((s) => (
            <li key={s.id} className={cn("grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto]", !s.enabled && "bg-background/40")}>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className={cn("font-semibold", !s.enabled && "text-muted-foreground")}>{s.name}</span>
                  <Badge variant="secondary">{KINDS.find(([k]) => k === s.kind)?.[1] ?? s.kind}</Badge>
                  {s.followLinks > 0 && <span className="text-xs text-muted-foreground">follows up to {s.followLinks} links</span>}
                </p>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="block truncate py-1.5 text-sm text-gold hover:underline">{s.url.replace(/^https?:\/\/(www\.)?/, "")}</a>
                {s.notes && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{s.notes}</p>}
              </div>
              <div className="flex flex-col gap-2 md:items-end">
                <SourceSwitch label="Read this site" checked={s.enabled} disabled={!canRun} onChange={(v) => flip(s, { enabled: v }, v ? `${s.name} is on` : `${s.name} is off`)} />
                <SourceSwitch
                  label="Use this site's photos (with credit)"
                  checked={s.imagesAllowed}
                  disabled={!canRun}
                  onChange={(v) => flip(s, { imagesAllowed: v }, v ? `Using ${s.name}'s photos, with credit` : `Not using ${s.name}'s photos`)}
                />
                <div className="flex flex-wrap gap-1 md:justify-end">
                  <Button size="sm" variant="ghost" onClick={() => runOne(s)} disabled={!canRun || !s.enabled}><Play aria-hidden="true" />Run just this</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)} disabled={!canRun} aria-label={`Edit ${s.name}`}><Pencil aria-hidden="true" />Edit</Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-700 dark:text-red-300 hover:bg-destructive/15 hover:text-red-800 dark:hover:text-red-200"
                    disabled={!canRun}
                    aria-label={`Delete ${s.name}`}
                    onClick={() =>
                      confirm({
                        title: `Delete ${s.name}?`,
                        body: <p>The scraper stops reading {host(s.url)}. Listings it already added stay. To stop it for a while instead, switch "Read this site" off.</p>,
                        confirmLabel: "Delete source",
                        destructive: true,
                        success: `Deleted ${s.name}`,
                        onConfirm: () => scraperDeleteSource(s.id),
                      })
                    }
                  >
                    <Trash2 aria-hidden="true" />Delete
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <SourceDialog source={editing} onClose={() => setEditing(null)} existing={list.map((s) => s.id)} />
    </section>
  );
}

function SourceSwitch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 md:flex-row-reverse">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} className="data-[state=checked]:bg-gold" />
      <Label htmlFor={id} className="text-sm font-normal">{label}</Label>
    </div>
  );
}

// Matches 0006: ^[a-z0-9][a-z0-9-]{1,59}$
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-").slice(0, 48).replace(/^-+|-+$/g, "");

function SourceDialog({ source, onClose, existing }: { source: ScrapeSource | "new" | null; onClose: () => void; existing: string[] }) {
  const id = useId();
  const isNew = source === "new";
  const [f, setF] = useState<ScrapeSource>(blank());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setF(source && source !== "new" ? source : blank());
    setError(null);
  }, [source]);
  function blank(): ScrapeSource {
    return { id: "", name: "", url: "", kind: "event", enabled: true, imagesAllowed: true, followLinks: 0, notes: null };
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (f.name.trim().length < 2) return setError("Enter the site's name.");
    let url: URL;
    try {
      url = new URL(f.url.trim());
      if (!/^https?:$/.test(url.protocol)) throw new Error();
    } catch {
      return setError("Enter the full page address, starting with https://");
    }
    const sid = isNew ? slug(`${f.name} ${url.pathname.split("/").filter(Boolean).pop() ?? ""}`) || slug(url.host) : f.id;
    if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(sid)) return setError("Give the source a name with some letters or numbers in it.");
    if (isNew && existing.includes(sid)) return setError("That source is already in the list.");
    if (f.followLinks < 0 || f.followLinks > 50) return setError("Follow between 0 and 50 links.");
    setBusy(true);
    try {
      await scraperSaveSource({ ...f, id: sid, url: url.toString() }, isNew);
      toast.success(isNew ? `Added ${f.name.trim()}` : `Saved ${f.name.trim()}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!source} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{isNew ? "Add a source" : `Edit ${f.name}`}</DialogTitle>
            <DialogDescription>A public page that lists events, places or things to buy in Rwanda. Check its terms and robots.txt allow reading it.</DialogDescription>
          </DialogHeader>
          <div className="my-5 space-y-4">
            <div>
              <Label htmlFor={`${id}-n`}>Name</Label>
              <Input id={`${id}-n`} className="mt-1.5" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} placeholder="Kigali Arena" />
            </div>
            <div>
              <Label htmlFor={`${id}-u`}>Page address</Label>
              <Input id={`${id}-u`} className="mt-1.5" type="url" inputMode="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://example.rw/events" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`${id}-k`}>What it lists</Label>
                <select id={`${id}-k`} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ScrapeKind })} className="mt-1.5 h-11 lg:h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                  {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
              <div>
                <Label htmlFor={`${id}-f`}>Links to follow</Label>
                <Input id={`${id}-f`} className="mt-1.5" inputMode="numeric" value={String(f.followLinks)} onChange={(e) => setF({ ...f, followLinks: Number(e.target.value.replace(/\D/g, "") || 0) })} aria-describedby={`${id}-f-h`} />
              </div>
            </div>
            <p id={`${id}-f-h`} className="-mt-2 text-xs text-muted-foreground">0 reads only this page. A number opens that many event or place pages linked from it.</p>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={`${id}-img`} className="font-normal">Use this site's photos (with credit)</Label>
              <Switch id={`${id}-img`} checked={f.imagesAllowed} onCheckedChange={(v) => setF({ ...f, imagesAllowed: v })} className="data-[state=checked]:bg-gold" />
            </div>
            <div>
              <Label htmlFor={`${id}-no`}>Notes <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Textarea id={`${id}-no`} className="mt-1.5" rows={3} value={f.notes ?? ""} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={2000} placeholder="Why it's on the list, what to watch for" />
            </div>
            {error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{error}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="gold" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden="true" />}{isNew ? "Add source" : "Save source"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── History ─────────────────────────────────────────────────────────────── */
function History({ runs, sources, canRun }: { runs: { data: ScrapeRun[] | undefined; loading: boolean; error: string | null }; sources: ScrapeSource[]; canRun: boolean }) {
  const id = useId();
  const list = runs.data ?? [];
  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="text-lg font-semibold">Run history</h2>
      {runs.loading ? (
        <Loader2 className="mt-3 h-5 w-5 animate-spin text-gold" aria-label="Loading" />
      ) : runs.error ? (
        <p className="mt-3 rounded-lg bg-destructive/15 px-3 py-2 text-sm text-red-800 dark:text-red-200" role="alert">{runs.error}</p>
      ) : list.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{canRun ? "No runs yet. Start one above, or wait for the schedule." : "Runs show here once the scraper runs on the server."}</p>
      ) : (
        <>
        {list.length >= 50 && <p className="mt-1 text-sm text-muted-foreground">The latest 50 runs.</p>}
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
          {list.map((r) => <RunRow key={r.id} r={r} name={r.sourceId ? sources.find((s) => s.id === r.sourceId)?.name ?? r.sourceId : "All sources"} />)}
        </ul>
        </>
      )}
    </section>
  );
}

function RunRow({ r, name }: { r: ScrapeRun; name: string }) {
  const took = r.startedAt && r.finishedAt ? mins(+new Date(r.finishedAt) - +new Date(r.startedAt)) : null;
  const added = (r.live ?? 0) + (r.pending ?? 0);
  // Listings this run added: scraped ones created while it ran (plus a minute's slack).
  const link = r.startedAt
    ? `/admin/listings?source=scraped&from=${encodeURIComponent(new Date(+new Date(r.startedAt) - 60e3).toISOString())}${r.finishedAt ? `&until=${encodeURIComponent(new Date(+new Date(r.finishedAt) + 60e3).toISOString())}` : ""}`
    : null;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 p-3 hover:bg-card/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold [&::-webkit-details-marker]:hidden">
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS[r.status].cls)}>{STATUS[r.status].label}</span>
          <span className="min-w-0 flex-1 basis-40">
            <span className="block truncate font-medium">{name}</span>
            <span className="block text-xs text-muted-foreground">
              {when(r.requestedAt)}, {r.trigger === "schedule" ? "on schedule" : `by ${r.requestedByName ?? "an admin"}`}
              {took && `, took ${took}`}
            </span>
          </span>
          {(r.status === "ok" || r.status === "failed") && (
            <span className="text-sm tabular-nums text-muted-foreground">
              {r.found ?? 0} found, {r.live ?? 0} live, {r.pending ?? 0} to review{r.updated ? `, ${r.updated} updated` : ""}
              {r.failedSources ? <span className="text-red-700 dark:text-red-300">, {r.failedSources} source{r.failedSources === 1 ? "" : "s"} failed</span> : null}
            </span>
          )}
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-3 border-t border-border bg-background/40 p-3 text-sm">
          {r.summary && <p>{r.summary}</p>}
          {r.error && <p className="rounded-lg bg-destructive/15 px-3 py-2 text-red-800 dark:text-red-200">{r.error}</p>}
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div><dt className="text-muted-foreground">Pages read</dt><dd className="tabular-nums">{r.pages ?? 0}</dd></div>
            <div><dt className="text-muted-foreground">Started</dt><dd>{r.startedAt ? when(r.startedAt) : "Not started"}</dd></div>
            <div><dt className="text-muted-foreground">Finished</dt><dd>{r.finishedAt ? when(r.finishedAt) : "Not yet"}</dd></div>
            <div><dt className="text-muted-foreground">Added</dt><dd className="tabular-nums">{added}</dd></div>
          </dl>
          {link && added > 0 && <Link to={link} className="inline-block font-medium text-gold hover:underline">See the listings this run added</Link>}
          {r.log != null && (
            <details>
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">Log</summary>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-background p-3 text-xs">{typeof r.log === "string" ? r.log : JSON.stringify(r.log, null, 2)}</pre>
            </details>
          )}
        </div>
      </details>
    </li>
  );
}
