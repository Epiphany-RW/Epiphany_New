import { backendMode } from "@/lib/store";

/**
 * Development only: says when the app is running without Supabase keys, so
 * accounts and posts are only saved in this browser. Never shown in a
 * production build.
 */
export function DevBackendNotice() {
  if (!import.meta.env.DEV || backendMode !== "local") return null;
  return (
    <p
      role="note"
      className="pointer-events-none fixed bottom-20 left-2 z-[60] max-w-[16rem] rounded-md border border-amber-400/40 bg-background/90 px-2 py-1 text-[11px] leading-snug text-amber-800 dark:text-amber-200 shadow md:bottom-2"
    >
      Dev: no Supabase keys in web/.env.local, so data is saved in this browser only.
    </p>
  );
}
