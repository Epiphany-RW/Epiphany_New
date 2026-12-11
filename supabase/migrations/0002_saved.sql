-- Epiphany: "Save for later".
--
-- Run after 0001_init.sql. Safe to run more than once.
-- Paste the whole file into Supabase > SQL Editor and press Run.
--
-- Access model: each person sees, adds and removes only their own saved
-- listings. Nobody else (operators included) can see who saved what.

create table if not exists public.saved (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  listing_id  text not null references public.listings (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- The primary key covers lookups by user; this one keeps listing deletes fast.
create index if not exists saved_listing_idx on public.saved (listing_id);

-- Data API access (table level): signed-in people only, no updates needed.
revoke all on table public.saved from anon, authenticated;
grant select, insert, delete on table public.saved to authenticated;
grant all on table public.saved to service_role;

alter table public.saved enable row level security;

drop policy if exists "saved: read own" on public.saved;
create policy "saved: read own" on public.saved
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "saved: add own" on public.saved;
create policy "saved: add own" on public.saved
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "saved: remove own" on public.saved;
create policy "saved: remove own" on public.saved
  for delete to authenticated
  using (user_id = (select auth.uid()));
