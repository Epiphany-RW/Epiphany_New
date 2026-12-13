/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Supabase project URL, e.g. https://abcd1234.supabase.co */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable (anon) key. Safe in the browser; never the service role key. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** "1" shows the "Continue with Google" button. */
  readonly VITE_SUPABASE_GOOGLE?: string;
  /** Password of the @test.invalid test accounts. Local development only. */
  readonly VITE_TEST_PASSWORD?: string;
  /** Public app address used by the admin site's "View on site" links. */
  readonly VITE_PUBLIC_SITE_URL?: string;
}

/** true in the admin site build (SITE=admin), false in the public app. Set in vite.config.ts. */
declare const __ADMIN_SITE__: boolean;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
