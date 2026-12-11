-- Epiphany: admin area.
--
-- Run after 0004_review_queue.sql. Safe to run more than once.
--
-- What this adds:
--   * profiles.suspended: a suspended account can still sign in and browse,
--     but the database refuses its new listings, listing edits and bookings.
--   * bookings.cancelled_at: admins can cancel a booking (the row is kept).
--   * The last admin can't be demoted or deleted (checked in the database,
--     so it holds for the app, the admin Edge Function and the SQL editor).
--   * public.admin_stats(): the overview numbers, for admins only.
--   * listings.ends_at: optional end of an event (Tour du Rwanda runs 9
--     days). An event stays listed until it ends, not until it starts.
--   * Admin delete on listings is already allowed by 0001 ("operators delete
--     own" includes admins); admin update/delete on operators and bookings too.
--
-- Changing someone's role, suspending, listing sign-in emails and deleting
-- accounts go through the "admin" Edge Function (supabase/functions/admin),
-- which checks the caller is an admin and then uses the service role key on
-- the server. The browser never gets that key, and people can't change their
-- own role or suspended flag: the API only lets them update name and consent.

-- ─────────────────────────────────────────────────────────────────────────────
-- Columns
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.profiles add column if not exists suspended boolean not null default false;
alter table public.profiles add column if not exists suspended_at timestamptz;
alter table public.bookings add column if not exists cancelled_at timestamptz;
alter table public.listings add column if not exists ends_at timestamptz;

do $$ begin
  alter table public.listings add constraint listings_ends_after_start
    check (ends_at is null or starts_at is null or ends_at > starts_at);
exception when duplicate_object then null;
end $$;

-- The live check in private.listings_guard (0001) wants an upcoming start.
-- A multi-day event that has started but not ended is still upcoming enough
-- to edit, so the rule becomes "hasn't ended yet". Patched in place so the
-- rest of the function stays exactly as 0001 wrote it; running this again
-- changes nothing.
do $$
declare def text;
begin
  def := pg_get_functiondef('private.listings_guard()'::regprocedure);
  def := replace(def,
    'new.starts_at is null or new.starts_at < now()',
    'new.starts_at is null or coalesce(new.ends_at, new.starts_at) < now()');
  execute def;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Helper: is the caller suspended? (Same pattern as private.is_admin.)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.is_suspended()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select suspended from public.profiles where id = (select auth.uid())), false);
$$;
revoke all on function private.is_suspended() from public;
grant execute on function private.is_suspended() to anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Suspended accounts can't post, edit listings or book.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.block_suspended()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Admins, the service role and the SQL editor (no auth.uid()) are not blocked.
  if (select auth.uid()) is not null and not private.is_admin() and private.is_suspended() then
    raise exception 'Your account is suspended, so you can''t post or book right now. Contact Epiphany if you think this is a mistake.'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists listings_block_suspended on public.listings;
create trigger listings_block_suspended before insert or update on public.listings
  for each row execute function private.block_suspended();

drop trigger if exists bookings_block_suspended on public.bookings;
create trigger bookings_block_suspended before insert on public.bookings
  for each row execute function private.block_suspended();

-- Cancelling a booking sets bookings.cancelled_at; 0001's "bookings: admin
-- update" policy already limits that to admins.

-- ─────────────────────────────────────────────────────────────────────────────
-- Never leave Epiphany without an admin.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.keep_one_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin'
     and (tg_op = 'DELETE' or new.role <> 'admin' or (new.suspended and not old.suspended))
     and (select count(*) from public.profiles where role = 'admin' and not suspended and id <> old.id) = 0 then
    raise exception 'This is the last active admin. Make someone else an admin first.'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.keep_one_admin() from public;

drop trigger if exists profiles_keep_one_admin on public.profiles;
create trigger profiles_keep_one_admin before update or delete on public.profiles
  for each row execute function private.keep_one_admin();

-- ─────────────────────────────────────────────────────────────────────────────
-- Admin policies that 0001 didn't have.
-- Profiles: admins may update any profile row through the API. Column grants
-- still limit what "authenticated" can change (name and consent), so role and
-- suspended only change through the Edge Function (service role).
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "profiles: admin update" on public.profiles;
create policy "profiles: admin update" on public.profiles
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- Saved lists: admins can read them for the overview count only through
-- admin_stats(); no extra policy needed.

-- ─────────────────────────────────────────────────────────────────────────────
-- Overview numbers. SECURITY DEFINER so it can count rows the caller can't
-- read; it refuses anyone who isn't an admin.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not private.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'users',            (select count(*) from public.profiles),
    'admins',           (select count(*) from public.profiles where role = 'admin'),
    'suspended',        (select count(*) from public.profiles where suspended),
    'operators',        (select count(*) from public.operators),
    'listings',         (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
                           select type || ':' || status as k, count(*) as n
                           from public.listings group by type, status) s),
    'eventsThisWeek',   (select count(*) from public.listings
                         where type = 'event' and status = 'live'
                           and coalesce(ends_at, starts_at) >= now() and starts_at < now() + interval '7 days'),
    'eventsThisMonth',  (select count(*) from public.listings
                         where type = 'event' and status = 'live'
                           and coalesce(ends_at, starts_at) >= now() and starts_at < now() + interval '30 days'),
    'bookings',         (select count(*) from public.bookings where cancelled_at is null),
    'bookings7d',       (select count(*) from public.bookings where cancelled_at is null and created_at >= now() - interval '7 days'),
    'saved',            (select count(*) from public.saved),
    'scraped24h',       (select count(*) from public.listings where source = 'scraped' and created_at >= now() - interval '24 hours'),
    'lastScrapedAt',    (select max(created_at) from public.listings where source = 'scraped')
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;
