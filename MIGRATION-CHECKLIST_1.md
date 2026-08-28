# Epiphany — Migration & Improvement Checklist

Source: `gbemilekeadesiyan-a11y/epiphany-rw-connect`
Target: _(new repo — name TBC)_

---

## Phase 0 — Decide the migration model

- [ ] **Pick one:**
  - **Fresh start** (recommended) — copy the working files, `git init`, first
    commit is yours. The bot contributor never appears. History is lost.
  - **Carry history** — push the existing commits to the new repo. You keep the
    64 commits, but `gpt-engineer-app[bot]` comes with them and you're back to
    needing `rewrite-history.sh`.
- [ ] If fresh start: archive the old repo rather than deleting it, so the
      history still exists somewhere if you ever need it.

---

## Phase 1 — Files to bring over

### Bring as-is
- [ ] `src/components/` — your own components (AppHeader, BottomNav, CTAButton,
      EpiphanyLogo, LoadingScreen, NavLink, ServiceCard, SiteNav, ThemeProvider,
      ThemeSwitcher)
- [ ] `src/pages/` — all 10 pages
- [ ] `src/hooks/` — useAuth, use-mobile, use-toast
- [ ] `src/integrations/supabase/` — client + generated types
- [ ] `src/lib/utils.ts`
- [ ] `src/App.tsx`, `src/main.tsx`, `src/index.css`, `src/App.css`
- [ ] `supabase/migrations/` — your schema
- [ ] `supabase/config.toml`
- [ ] `tailwind.config.ts`, `postcss.config.js`, `components.json`
- [ ] `tsconfig*.json`, `eslint.config.js`
- [ ] `public/` — favicons, robots.txt, manifest

### Bring, but cleaned first (see `remove-lovable.patch`)
- [ ] `index.html` — Lovable canonical URL, OG images, `@Lovable` handle
- [ ] `vite.config.ts` — `lovable-tagger` import + plugin
- [ ] `package.json` — `lovable-tagger` dep, and rename the project (it is
      currently called `vite_react_shadcn_ts`)
- [ ] `src/main.tsx` — `lovableproject.com` preview check
- [ ] `README.md` — rewrite
- [ ] `src/assets/` — bring, but compress first (Phase 4)

### Do NOT bring
- [ ] `supabase/functions/fetch-rwanda-content/` — the AI generator
- [ ] `.env` — recreate locally from `.env.example`, never commit it
- [ ] `bun.lockb` — pick one package manager; you already have `package-lock.json`
- [ ] `package-lock.json` — regenerate with `npm install` after the new
      `package.json` is in place
- [ ] `node_modules/`, `dist/`
- [ ] The 35 unused shadcn components (Phase 4)

---

## Phase 2 — Secrets and backend

- [ ] Add `.env` to `.gitignore` **before** the first commit
- [ ] Commit `.env.example` with empty values
- [ ] Rotate the Supabase anon key — the old one is in the old repo's history
- [ ] Delete `LOVABLE_API_KEY` from Supabase project settings
- [ ] Confirm Row Level Security policies still work after any schema changes
- [ ] Decide: same Supabase project, or a fresh one?

---

## Phase 3 — First commit and deploy

- [ ] `npm install` — regenerate the lockfile
- [ ] `npm run build` — must pass before the first commit
- [ ] `git init && git add -A && git commit -m "Initial commit"`
- [ ] Push to the new repo
- [ ] Point Vercel at the new repo
- [ ] Set the environment variables in Vercel (they do not come from `.env`)
- [ ] Update `index.html` canonical + `og:url` to the final production URL
- [ ] Add your own `public/og-image.png`

---

## Phase 4 — Improvements (in priority order)

### 1. Compress the images — biggest win
`src/assets/` is **22MB**. Individual files reach 2.8MB. For a PWA aimed at
users on mobile data in Rwanda, this is the most damaging thing in the repo.

- [ ] Resize to a sane max width (1600px is plenty for a phone-first app)
- [ ] Convert to WebP
- [ ] Re-check `du -sh src/assets` — you should land near 1–2MB total

### 2. Actually use React Query
`App.tsx` wraps everything in `QueryClientProvider`, but there is not a single
`useQuery` in the codebase. All three content pages hand-roll fetching.

- [ ] Convert `Events.tsx`, `Marketplace.tsx`, `Articles.tsx` to `useQuery`
- [ ] Delete the manual `loading` / `refreshing` state that becomes redundant
- [ ] `refetch()` replaces the custom refresh handler

### 3. Delete unused UI components
35 of 49 are never imported: accordion, alert-dialog, alert, aspect-ratio,
breadcrumb, calendar, carousel, chart, checkbox, collapsible, command,
context-menu, dialog, drawer, dropdown-menu, form, hover-card, input-otp,
menubar, navigation-menu, pagination, popover, progress, radio-group,
resizable, scroll-area, select, separator, sheet, sidebar, slider, switch,
table, textarea, toggle-group, toggle.

- [ ] Delete them
- [ ] Remove the matching `@radix-ui/*` deps from `package.json`
- [ ] `npm run build` to confirm nothing broke

### 4. Seed the content tables
`events`, `marketplace_products` and `articles` are empty now that the generator
is gone.

- [ ] Write a seed migration with real Rwandan venues, products and articles
- [ ] Or add rows manually in the Supabase table editor

### 5. Reduce duplication
The three content pages are near-identical: fetch a table, filter by category,
render cards, show skeletons.

- [ ] Extract a shared `useContent(table)` hook
- [ ] Extract a shared category-filter component

### 6. Housekeeping
- [ ] Rename the package from `vite_react_shadcn_ts`
- [ ] Add a GitHub Action running `npm run lint` and `npm run build` on push
- [ ] Add an error boundary around `AppRoutes`
- [ ] Review the title "Rwanda's Intelligence Engine" — it was written to sell
      the AI angle you have now removed
