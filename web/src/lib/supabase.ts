/**
 * Supabase client. Reads the project URL and the publishable (anon) key from
 * web/.env.local:
 *
 *   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
 *   VITE_SUPABASE_ANON_KEY=<publishable or anon key>
 *
 * When either is missing, `supabase` is null and the app falls back to the
 * localStorage backend (see store.ts). Never put the service role key here:
 * everything prefixed VITE_ ends up in the browser.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from "./env";

/**
 * Opened from a password reset email? Read before the client below tidies the
 * address bar: "type=recovery" in the hash (implicit flow) or a "code" on
 * /reset-password (PKCE). `error` is Supabase's reason when the link failed
 * (expired or already used).
 */
const loc = typeof window !== "undefined" ? window.location : null;
const hash = new URLSearchParams(loc?.hash.slice(1) ?? "");
export const recoveryLink = {
  opened: !!loc && (hash.get("type") === "recovery" || (loc.pathname === "/reset-password" && new URLSearchParams(loc.search).has("code"))),
  error: hash.get("error_description") || (loc ? new URLSearchParams(loc.search).get("error_description") : null),
};

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

/** Public Storage bucket for listing photos. Files go in "<user id>/...". */
export const PHOTO_BUCKET = "listing-photos";
