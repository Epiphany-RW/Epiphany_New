import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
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

/** Load data from the store and reload it whenever the store changes. */
export function useStoreQuery<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const v = useStoreVersion();
  const [state, setState] = useState<AsyncState<T>>({ data: undefined, loading: true, error: null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: s.data === undefined, error: null }));
    run().then(
      (data) => alive && setState({ data, loading: false, error: null }),
      (e: unknown) => alive && setState({ data: undefined, loading: false, error: e instanceof Error ? e.message : "Something went wrong." }),
    );
    return () => {
      alive = false;
    };
  }, [run, v]);
  return state;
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
