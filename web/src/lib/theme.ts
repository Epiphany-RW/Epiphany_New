/**
 * Light, dark or "same as this device". Saved in localStorage under
 * "epiphany-theme". No choice yet means dark, the original look. The inline
 * script in index.html applies the same rule before the first paint; keep
 * the two in step.
 */
import { useSyncExternalStore } from "react";

export type ThemeChoice = "light" | "dark" | "system";
export type Theme = "light" | "dark";

const KEY = "epiphany-theme";
/** Browser bar colour per theme (meta theme-color), matching the page background. */
const BAR: Record<Theme, string> = { dark: "#0b1a3d", light: "#f4f6fb" };
const lightQuery = () => window.matchMedia("(prefers-color-scheme: light)");

export function getThemeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    /* storage blocked */
  }
  return "dark";
}

export function resolveTheme(c: ThemeChoice = getThemeChoice()): Theme {
  if (c === "system") return lightQuery().matches ? "light" : "dark";
  return c;
}

const listeners = new Set<() => void>();
function apply() {
  const t = resolveTheme();
  const root = document.documentElement;
  root.classList.toggle("dark", t === "dark");
  root.classList.toggle("light", t === "light");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[t]);
  listeners.forEach((fn) => fn());
}

export function setThemeChoice(c: ThemeChoice) {
  try {
    localStorage.setItem(KEY, c);
  } catch {
    /* storage blocked: applies to this page only */
  }
  apply();
}

if (typeof window !== "undefined") {
  // "System" follows the device when it switches (e.g. at sunset).
  lightQuery().addEventListener?.("change", () => getThemeChoice() === "system" && apply());
  // Another tab changed it.
  window.addEventListener("storage", (e) => e.key === KEY && apply());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** The saved choice and the theme in use now; re-renders when either changes. */
export function useTheme(): { choice: ThemeChoice; theme: Theme } {
  const choice = useSyncExternalStore(subscribe, getThemeChoice, () => "dark" as ThemeChoice);
  const theme = useSyncExternalStore(subscribe, () => resolveTheme(), () => "dark" as Theme);
  return { choice, theme };
}
