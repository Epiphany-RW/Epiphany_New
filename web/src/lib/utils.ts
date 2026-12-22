import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const uid = (prefix: string) => prefix + "-" + Math.random().toString(36).slice(2, 9);

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export { safeNext } from "./safe-next";
