import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const uid = (prefix: string) => prefix + "-" + Math.random().toString(36).slice(2, 9);

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Only allow in-app paths as post-login redirects. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  if (next.startsWith("/login")) return null;
  return next;
}
