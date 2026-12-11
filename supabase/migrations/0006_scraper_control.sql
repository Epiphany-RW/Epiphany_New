-- Epiphany: admins control the scraper from the admin panel.
--
-- Run after 0005_admin.sql. Safe to run more than once.
--
-- What this adds:
--   * scrape_sources: the pages the scraper reads (seeded from
--     scraper/sources.json, keeping each source's enabled flag and notes).
--     Admins add, edit, switch off or delete sources here.
--   * scrape_settings: one row (id = 1): how often the scheduled run happens,
--     whether listings may go live without review, the AI provider and model,
--     and a pause switch for the schedule.
--   * scrape_runs: the run queue and history. Admins queue a manual run (one
--     source or all) and may cancel it while it is still queued; the scraper
--     worker (service role key, on the server) does everything else.
--   * listings.status 'needs_photo': a scraped listing that is fine except it
--     has no photo we may use. Admins handle these in their own list.
--
-- Only admins (private.is_admin()) can read or change these tables through
-- the API. Nobody else gets any access. The worker uses the service role key,
-- which bypasses row-level security.

-- ─────────────────────────────────────────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.scrape_sources (
  id              text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  url             text not null check (url ~ '^https?://' and char_length(url) <= 2048),
  kind            text not null default 'mixed' check (kind in ('event', 'place', 'item', 'mixed')),
  enabled         boolean not null default true,
  images_allowed  boolean not null default true,
  follow_links    integer not null default 0 check (follow_links between 0 and 50),
  notes           text check (notes is null or char_length(notes) <= 2000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.scrape_settings (
  id              integer primary key default 1 check (id = 1),
  interval_hours  integer not null default 6 check (interval_hours between 1 and 168),
  auto_live       boolean not null default true,
  provider        text not null default 'xai' check (provider in ('xai', 'anthropic')),
  model           text not null default 'grok-4.3' check (char_length(btrim(model)) between 1 and 100),
  paused          boolean not null default false,
  updated_at      timestamptz not null default now()
);

create table if not exists public.scrape_runs (
  id              uuid primary key default gen_random_uuid(),
  trigger         text not null check (trigger in ('manual', 'schedule')),
  source_id       text,                     -- null = every enabled source
  requested_by    uuid default auth.uid() references auth.users (id) on delete set null,
  requested_at    timestamptz not null default now(),
  status          text not null default 'queued'
                  check (status in ('queued', 'running', 'ok', 'failed', 'cancelled')),
  started_at      timestamptz,
  finished_at     timestamptz,
  pages           integer,
  found           integer,
  live            integer,
  pending         integer,
  updated         integer,
  failed_sources  integer,
  summary         text,
  error           text,
  log             jsonb
);

-- At most one queued manual run at a time.
create unique index if not exists scrape_runs_one_queued_manual
  on public.scrape_runs ((true)) where status = 'queued' and trigger = 'manual';
-- The worker's lookups: the next queued run, the last scheduled run, the history list.
create index if not exists scrape_runs_status_idx  on public.scrape_runs (status, requested_at);
create index if not exists scrape_runs_trigger_idx on public.scrape_runs (trigger, requested_at desc);

drop trigger if exists scrape_sources_touch on public.scrape_sources;
create trigger scrape_sources_touch before update on public.scrape_sources
  for each row execute function private.touch_updated_at();
drop trigger if exists scrape_settings_touch on public.scrape_settings;
create trigger scrape_settings_touch before update on public.scrape_settings
  for each row execute function private.touch_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- listings.status: add 'needs_photo'
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.listings drop constraint if exists listings_status_check;
alter table public.listings add constraint listings_status_check
  check (status in ('draft', 'needs_fixes', 'pending_review', 'live', 'removed', 'needs_photo'));

-- Operators can't set 'needs_photo' (listings_guard already blocks
-- 'removed' and 'pending_review'; admins and the service role may).
create or replace function private.listings_needs_photo_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'needs_photo'
     and (tg_op = 'INSERT' or old.status is distinct from 'needs_photo')
     and (select auth.uid()) is not null
     and not private.is_admin() then
    raise exception 'You can''t set that status on a listing.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.listings_needs_photo_guard() from public;

drop trigger if exists listings_needs_photo_guard on public.listings;
create trigger listings_needs_photo_guard before insert or update on public.listings
  for each row execute function private.listings_needs_photo_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- Data API access: admins only (row-level security below), nothing for anon.
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on table public.scrape_sources, public.scrape_settings, public.scrape_runs from anon, authenticated;
grant select, insert, update, delete on table public.scrape_sources  to authenticated;
grant select, insert, update, delete on table public.scrape_settings to authenticated;
grant select on table public.scrape_runs to authenticated;
-- Admins queue a run (trigger, source_id; status must be 'queued') and cancel
-- one (status only). Counts, times and logs are written by the worker alone.
grant insert (trigger, source_id, status) on table public.scrape_runs to authenticated;
grant update (status) on table public.scrape_runs to authenticated;
grant all on table public.scrape_sources, public.scrape_settings, public.scrape_runs to service_role;

alter table public.scrape_sources  enable row level security;
alter table public.scrape_settings enable row level security;
alter table public.scrape_runs     enable row level security;

drop policy if exists "scrape_sources: admins" on public.scrape_sources;
create policy "scrape_sources: admins" on public.scrape_sources
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "scrape_settings: admins" on public.scrape_settings;
create policy "scrape_settings: admins" on public.scrape_settings
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "scrape_runs: admins read" on public.scrape_runs;
create policy "scrape_runs: admins read" on public.scrape_runs
  for select to authenticated
  using ((select private.is_admin()));

drop policy if exists "scrape_runs: admins queue manual" on public.scrape_runs;
create policy "scrape_runs: admins queue manual" on public.scrape_runs
  for insert to authenticated
  with check ((select private.is_admin()) and trigger = 'manual' and status = 'queued'
              and requested_by = (select auth.uid()));

drop policy if exists "scrape_runs: admins cancel queued" on public.scrape_runs;
create policy "scrape_runs: admins cancel queued" on public.scrape_runs
  for update to authenticated
  using ((select private.is_admin()) and status = 'queued')
  with check ((select private.is_admin()) and status = 'cancelled');

-- ─────────────────────────────────────────────────────────────────────────────
-- Seed (only rows that don't exist yet, so admin edits survive a re-run)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.scrape_settings (id) values (1) on conflict (id) do nothing;

insert into public.scrape_sources (id, name, url, kind, enabled, images_allowed, follow_links, notes) values
  ('tour-du-rwanda', 'Tour du Rwanda', 'https://tourdurwanda.rw/the-race', 'event', true, true, 0, 'Official site of the race (Rwanda Cycling Federation). 2027 edition, 20 to 28 Feb 2027. No JSON-LD, so the AI (Grok) reads it. robots.txt allows all. Images: Organiser (Rwanda Cycling Federation) promoting its own race on its own site.'),
  ('tour-du-rwanda-side-events', 'Tour du Rwanda', 'https://tourdurwanda.rw/side-events', 'event', true, true, 0, 'Side events around the race. No JSON-LD, so the AI (Grok) reads it. Images: Organiser promoting its own side events on its own site.'),
  ('kwita-izina', 'Kwita Izina', 'https://kwitaizina.rw/', 'event', true, true, 0, 'Official site of the gorilla naming ceremony (RDB). Usually only lists the next date a few months ahead; past editions are dropped. Images: RDB promoting its own ceremony on the event''s own site.'),
  ('kigali-universe-events', 'Kigali Universe', 'https://kigaliuniverse.com/events', 'event', true, true, 0, 'Kigali venue''s own events page. Showed ''No Events Available'' on 10 Dec 2026; kept so new events are picked up. Images: Venue promoting its own events on its own site.'),
  ('kigali-genocide-memorial', 'Kigali Genocide Memorial', 'https://kgm.rw/visit/', 'place', true, true, 0, 'Official visitor page. robots.txt allows all. No Place JSON-LD, so the AI (Grok) reads it. Images: The memorial presenting itself on its own visitor page.'),
  ('inema-arts-center', 'Inema Arts Center', 'https://inemaartcenter.com/', 'mixed', true, true, 0, 'Official site of the Kigali gallery. No JSON-LD, so the AI (Grok) reads it. Images: Gallery promoting itself and its own shows on its own site.'),
  ('ishyo-arts-centre', 'Ishyo Arts Centre', 'https://www.ishyoartscentre.org/', 'mixed', true, true, 0, 'Kigali arts NGO that runs Kina Festival and other festivals. Mostly organisation text; may yield nothing until festival dates are posted. Images: Arts centre promoting its own festivals and venue on its own site.'),
  ('azizi-life-experiences', 'Azizi Life', 'https://visit-rwanda.azizilife.com/', 'place', true, true, 0, 'Azizi Life''s own page for its hotel and artisan experiences near Muhanga. robots.txt allows * (it blocks AI training crawlers and sets ai-train=no, which we respect: we only extract, never train). No ai-input signal is set. Images: Azizi Life promoting its own hotel and experiences on its own site.'),
  ('azizi-life-shop', 'Azizi Life', 'https://www.azizilife.com/shop', 'item', false, true, 12, 'Off until this maker agrees to be listed on Epiphany (they''re a partnership lead, not a listing yet). Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('question-coffee', 'Question Coffee', 'https://www.questioncoffee.com/shop/', 'item', false, true, 12, 'Off until this maker agrees to be listed on Epiphany (they''re a partnership lead, not a listing yet). Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('eventbrite-kigali', 'Eventbrite', 'https://www.eventbrite.com/d/rwanda--kigali/events/', 'mixed', false, false, 0, 'Terms of Service section 13 forbid scraping, crawling or any automated means to extract data. Do not enable. Ask organisers to list directly instead. Images: Its terms forbid automated extraction of its content, so no reuse of its images.'),
  ('allevents-kigali', 'AllEvents', 'https://allevents.in/kigali', 'mixed', false, true, 0, 'Aggregator that republishes other people''s events; robots.txt allows generic bots but its terms page could not be checked. Off until Tobi reviews the terms. Prefer the organisers'' own pages. Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('ticqet', 'Ticqet', 'https://www.ticqet.rw/', 'mixed', false, true, 0, 'Direct competitor (confirmed by Tobi). Its events load with JavaScript and BK Arena sells through it. Do not scrape a competitor; approach organisers instead. Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('bk-arena-events', 'BK Arena', 'https://bkarena.rw/events/', 'mixed', false, true, 0, 'Official page loads, but the events come from a Ticqet widget via JavaScript, so the HTML has no listings. Ask BK Arena for a feed or list them by hand. Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('visit-rwanda-events', 'Visit Rwanda', 'https://visitrwanda.com/events/', 'mixed', false, true, 0, 'Official RDB page loads, but its event list is built with JavaScript and the HTML has none. The site''s event pages found through its sitemap (Ironman, Africa CEO Forum, Move Afrika) were past or had no year. Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('rcb-events', 'Rwanda Convention Bureau', 'https://rcb.rw/events', 'mixed', false, true, 0, 'Official conference calendar, but it is rendered in the browser (Next.js) with no data in the HTML. Would need a headless browser or an RCB feed. Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('kcc-rw', 'kcc.rw', 'https://www.kcc.rw/', 'mixed', false, true, 0, 'Not the official Kigali Convention Centre site: it is a travel blog with car hire and gorilla trekking ads, and /events is a 404. Do not use as a source. Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.'),
  ('goethe-kigali', 'Goethe-Institut Kigali', 'https://www.goethe.de/ins/rw/en/ver.cfm', 'mixed', false, true, 0, 'Returns 403 Forbidden to our bot. Respect the block. Images: On by default (Tobi, 10 Dec 2026): the page''s own image, credited to the site with a link. An admin can switch it off if the owner asks.')
on conflict (id) do nothing;
