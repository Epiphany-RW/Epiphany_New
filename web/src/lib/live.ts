/**
 * Keeps open pages up to date with changes made elsewhere (a sign-up, a
 * booking, a scraper run). Every useStoreQuery on the page registers here.
 * Pages that call useAutoRefresh (the admin frame, My account) re-read them
 * when the tab is shown again, when the connection comes back and, in the
 * admin area, every 30 seconds. These reads are quiet: what's on screen stays
 * until the new data is in, and stays if the read fails (LiveStatus says so).
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { refreshAccount } from "./store";

export interface LiveQuery {
  /** Read again in the background. Joins a read that is already on its way. */
  refresh: () => Promise<void>;
  /** When the data on screen was loaded; null before the first load. */
  updatedAt: number | null;
  /** Why the last read failed; null when it worked. */
  failed: string | null;
}

/** Give up waiting on a read after this long, so a lost request can't block the next one. */
export const READ_TIMEOUT = 60e3;
/** Returning to a tab fires several browser events; data this fresh isn't read again. */
const FRESH = 2e3;

const queries = new Set<LiveQuery>();
const listeners = new Set<() => void>();
let version = 0;
let autoPages = 0;
let running: Promise<void> | null = null;

export function liveChanged() {
  version++;
  listeners.forEach((fn) => fn());
}
export function registerQuery(q: LiveQuery) {
  queries.add(q);
  liveChanged();
  return () => {
    queries.delete(q);
    liveChanged();
  };
}
/** A page with auto refresh is open: failed re-reads keep the old data, and LiveStatus reports them. */
export const keepsOldData = () => autoPages > 0;

const timeout = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Re-read everything on the page. Only one at a time: a second call waits for the first. */
export function refreshAll(opts: { skipFresh?: boolean } = {}): Promise<void> {
  if (running) return running;
  const due = [...queries].filter((q) => !opts.skipFresh || q.failed || q.updatedAt === null || Date.now() - q.updatedAt >= FRESH);
  if (!due.length) return Promise.resolve();
  // The account too: being made an operator, suspended or no longer an admin happens elsewhere.
  const all = Promise.all([refreshAccount().catch(() => undefined), ...due.map((q) => q.refresh())]);
  const mine = Promise.race([all, timeout(READ_TIMEOUT)]).then(() => {
    running = null;
    liveChanged();
  });
  running = mine;
  liveChanged();
  return mine;
}

/** Keep this page's data current: on return to the tab, on reconnect, and every `every` ms while it's visible. */
export function useAutoRefresh(every: number | null) {
  useEffect(() => {
    autoPages++;
    const go = () => {
      if (document.visibilityState === "visible") void refreshAll({ skipFresh: true });
    };
    const timer = every ? window.setInterval(go, every) : 0;
    document.addEventListener("visibilitychange", go);
    window.addEventListener("focus", go);
    window.addEventListener("online", go);
    return () => {
      autoPages--;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", go);
      window.removeEventListener("focus", go);
      window.removeEventListener("online", go);
    };
  }, [every]);
}

export interface LiveState {
  /** Data sources on this page. */
  count: number;
  /** When the oldest data on screen was loaded. */
  updatedAt: number | null;
  failed: string | null;
  /** Something on the page has never loaded. */
  missing: boolean;
}
const liveState = (): LiveState => {
  const all = [...queries];
  const times = all.map((q) => q.updatedAt).filter((t): t is number => t !== null);
  const bad = all.find((q) => q.failed);
  return { count: all.length, updatedAt: times.length ? Math.min(...times) : null, failed: bad?.failed ?? null, missing: all.some((q) => q.failed && q.updatedAt === null) };
};

/** What LiveStatus shows, plus a manual refresh. */
export function useLive() {
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
  );
  const [asked, setAsked] = useState(false);
  const [said, setSaid] = useState<LiveState | null>(null);
  const refresh = async () => {
    setAsked(true);
    setSaid(null);
    await refreshAll();
    setAsked(false);
    setSaid(liveState());
  };
  return { ...liveState(), refreshing: asked, refresh, said };
}
