import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const STORE = "ep_scroll";
const KEEP = 50;
/** How long to wait for a list to load before giving up on its old position. */
const WAIT_MS = 3000;
/** The page has settled once its height has not changed for this long. */
const SETTLE_MS = 400;

function read(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(STORE) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

const positions = new Map<string, number>(typeof window === "undefined" ? [] : Object.entries(read()));

function persist() {
  while (positions.size > KEEP) positions.delete(positions.keys().next().value!);
  try {
    sessionStorage.setItem(STORE, JSON.stringify(Object.fromEntries(positions)));
  } catch {
    /* storage blocked: still works until the tab reloads */
  }
}

if (typeof window !== "undefined") {
  // The browser restores before the listings are there, so it lands in the wrong place. We do it here instead.
  window.history.scrollRestoration = "manual";
  window.addEventListener("pagehide", persist);
}

/** The first page of the visit was typed or followed, not reached with Back or a reload. */
let freshVisit =
  typeof window !== "undefined" &&
  (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "navigate";

/**
 * A new page starts at the top. Going back returns to where the person was:
 * open the 20th place in a list, go back, and the 20th place is still there.
 */
export function useScrollMemory() {
  const { key, pathname, search } = useLocation();
  const how = useNavigationType();
  const lastPath = useRef<string | null>(null);

  useLayoutEffect(() => {
    const id = `${key}${pathname}${search}`;
    const samePage = lastPath.current === pathname;
    lastPath.current = pathname;
    const y = how === "POP" && !freshVisit ? positions.get(id) : undefined;
    freshVisit = false;

    let frame = 0;
    let restoring = false;
    const root = document.documentElement;
    const stop = () => {
      if (restoring) root.style.removeProperty("overflow-anchor");
      restoring = false;
      cancelAnimationFrame(frame);
    };
    if (y) {
      restoring = true;
      // While the list loads, the browser would hold on to what is on screen (the
      // footer) and get pushed down with it. Off until the page has settled.
      root.style.setProperty("overflow-anchor", "none");
      const until = performance.now() + WAIT_MS;
      let height = 0;
      let since = performance.now();
      const go = () => {
        const now = performance.now();
        if (root.scrollHeight !== height) {
          height = root.scrollHeight;
          since = now;
        }
        const reachable = height - window.innerHeight >= y;
        if (reachable && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
        if ((reachable && now - since > SETTLE_MS) || now > until) {
          if (!reachable) window.scrollTo(0, y);
          stop();
        } else frame = requestAnimationFrame(go);
      };
      go();
    } else if (!samePage) window.scrollTo(0, 0);

    const save = () => {
      if (!restoring) positions.set(id, Math.round(window.scrollY));
    };
    // Someone who starts scrolling themselves wins.
    const takeOver = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    takeOver.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      stop();
      takeOver.forEach((e) => window.removeEventListener(e, stop));
      window.removeEventListener("scroll", save);
    };
  }, [key, pathname, search, how]);
}
