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

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

/** Public Storage bucket for listing photos. Files go in "<user id>/...". */
export const PHOTO_BUCKET = "listing-photos";
