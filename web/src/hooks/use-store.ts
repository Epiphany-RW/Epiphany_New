import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { keepsOldData, type LiveQuery, liveChanged, READ_TIMEOUT, registerQuery } from "@/lib/live";
import * as store from "@/lib/store";
import type { GeoPoint, User } from "@/lib/types";

/** Re-render when anything in the data layer changes. */
export function useStoreVersion() {
  return useSyncExternalStore(store.subscribe, store.getVersion);
}

export function useUser(): User | null {
  useStoreVersion();
  return store.currentUser();
}

export interface AsyncState<T> {
  data: T | undefined;
  loading: boolean;
  error: string | null;
}

/**
 * Set while signing out on purpose, so pages that need an account don't
 * flash the sign-in page before the app moves on (RequireAuth, RequireAdmin).
 */
export const signingOut = { current: false };

interface QueryState<T> {
  /** Which question this answers; data for other deps (another user, another date range) is never shown. */
  run: () => Promise<T>;
  data: T | undefined;
  loaded: boolean;
  error: string | null;
}

/**
 * Load data from the store and reload it whenever the store changes. `reload`
 * tries again after an error (and shows the page loading); `refresh` re-reads
 * quietly. Pages with useAutoRefresh also pick up changes made elsewhere and
 * keep showing the last data when a re-read fails (lib/live.ts).
 */
export function useStoreQuery<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> & { reload: () => void; refresh: () => Promise<void> } {
  const v = useStoreVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const [state, setState] = useState<QueryState<T>>({ run, data: undefined, loaded: false, error: null });
  const [job] = useState(() => ({ id: 0, startedAt: 0, promise: null as Promise<void> | null }));
  const [live] = useState<LiveQuery>(() => ({ refresh: () => Promise.resolve(), updatedAt: null, failed: null }));

  /** Starts a read; an older one still on its way is ignored when it lands. */
  const start = useCallback((): Promise<void> => {
    const id = ++job.id;
    const promise = Promise.resolve()
      .then(run)
      .then(
        (data) => {
          if (job.id !== id) return;
          setState({ run, data, loaded: true, error: null });
          live.updatedAt = Date.now();
          live.failed = null;
        },
        (e: unknown) => {
          if (job.id !== id) return;
          const error = e instanceof Error ? e.message : "Something went wrong.";
          const keep = keepsOldData();
          setState((s) => (keep && s.run === run && s.loaded ? s : { run, data: undefined, loaded: false, error }));
          if (!keep) live.updatedAt = null;
          live.failed = error;
        },
      )
      .then(() => {
        if (job.id !== id) return;
        job.promise = null;
        liveChanged();
      });
    job.startedAt = Date.now();
    job.promise = promise;
    return promise;
  }, [run, job, live]);
  const refresh = useCallback(() => (job.promise && Date.now() - job.startedAt < READ_TIMEOUT ? job.promise : start()), [job, start]);

  useEffect(() => {
    live.refresh = refresh;
    live.updatedAt = null;
    live.failed = null;
  }, [live, refresh]);
  useEffect(() => registerQuery(live), [live]);
  useEffect(() => {
    void start();
    return () => {
      job.id++;
      job.promise = null;
    };
  }, [start, v, job]);

  const reload = useCallback(() => {
    setState((s) => ({ ...s, error: null }));
    void start();
  }, [start]);
  const now = state.run === run ? state : { data: undefined, loaded: false, error: null };
  return { data: now.data, loading: !now.loaded && now.error === null, error: now.error, reload, refresh };
}

/** "Near me": the saved position plus a toggle that asks the browser for it. */
export function usePosition() {
  useStoreVersion();
  const pos = store.getSavedPosition();
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = useCallback(async (): Promise<GeoPoint | null> => {
    setError(null);
    if (store.getSavedPosition()) {
      store.clearPosition();
      return null;
    }
    setLocating(true);
    try {
      return await store.locate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't find your location.");
      return null;
    } finally {
      setLocating(false);
    }
  }, []);
  return { pos, locating, error, toggle };
}

export function useMediaQuery(query: string) {
  const get = () => (typeof window !== "undefined" ? window.matchMedia(query).matches : false);
  const [match, setMatch] = useState(get);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return match;
}
