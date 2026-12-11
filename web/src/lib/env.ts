/** Build-time settings from web/.env.local (see web/.env.example). No imports, so it stays tiny. */
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL?.trim() || "";
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || "";
/** True when both Supabase values are set; otherwise the app uses localStorage. */
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
