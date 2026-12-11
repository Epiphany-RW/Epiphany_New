-- Epiphany: hardening after the QA audit.
--
-- Run after 0010_booking_links_data.sql. Safe to run more than once.
--
-- 1. Suspended admins lose admin rights. private.is_admin() now also needs
--    "not suspended", so every policy and trigger that asks it (and
--    private.block_suspended from 0005) treats a suspended admin like any
--    suspended account: no admin area, no posting, no booking.
-- 2. Bookings (private.bookings_guard, rewritten in full from 0001):
--      * no bookings on events that have ended,
--      * no bookings on listings without an operator (nobody would receive
--        them; those listings link to their official site instead),
--      * event capacity and item stock are enforced: the non-cancelled
--        quantity already booked plus this booking can't go over the limit,
--      * "today" for a planned visit is today in Kigali, not UTC.
--    public.listing_booked(lid) lets the app show "Only 3 left" / "Sold out"
--    (a number only, for live listings).
-- 3. Visitors can cancel their own booking. They may only set cancelled_at
--    (column grant), only on their own, not-yet-cancelled bookings (policy),
--    and the database stamps the time. Admins keep cancelling as before.
-- 4. Taking a listing down remembers the status it had
--    (listings.status_before_removal), so restoring it never publishes
--    something nobody reviewed. The app restores to live only when it was
--    live and still passes the check.
-- 5. Scraper runs: admins can mark a run stuck in "running" as failed (the
--    worker stopped mid-run), setting only status, finished_at and error.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. is_admin: same signature, security definer and search_path as 0001.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin' and not suspended
  );
$$;

revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Bookings guard
-- ─────────────────────────────────────────────────────────────────────────────

-- Non-cancelled quantity booked on a listing. SECURITY DEFINER: the guard runs
-- as the person booking, who can't read other people's bookings.
create or replace function private.booked_qty(lid text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(qty), 0)::integer from public.bookings
  where listing_id = lid and cancelled_at is null;
$$;
revoke all on function private.booked_qty(text) from public;
grant execute on function private.booked_qty(text) to authenticated, service_role;

-- For the listing page: how many places or items are taken on a live listing.
create or replace function public.listing_booked(lid text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.listings where id = lid and status = 'live')
              then private.booked_qty(lid) end;
$$;
revoke all on function public.listing_booked(text) from public;
grant execute on function public.listing_booked(text) to anon, authenticated, service_role;

create or replace function private.bookings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  me    uuid := (select auth.uid());
  l     public.listings;
  ends  timestamptz;
  lim   integer;
  taken integer;
begin
  new.created_at := now();
  new.cancelled_at := null;
  if me is not null and not private.is_admin() then
    new.user_id := me;
  end if;

  select * into l from public.listings where id = new.listing_id;
  if not found or l.status <> 'live' then
    raise exception 'This listing isn''t taking bookings right now.' using errcode = '23514';
  end if;

  if l.operator_id is null then
    raise exception 'This listing doesn''t take bookings through Epiphany.' using errcode = '23514';
  end if;

  -- Events: closed once they start (one-off) or end (with an end; an end at
  -- midnight Kigali time means "all of that day"), as the app shows it.
  if l.type = 'event' and l.starts_at is not null then
    if l.ends_at is not null then
      ends := l.ends_at + case when (l.ends_at at time zone 'Africa/Kigali')::time = time '00:00'
                               then interval '1 day' else interval '0' end;
    else
      ends := l.starts_at;
    end if;
    if ends < now() then
      raise exception 'This event has ended, so it isn''t taking bookings.' using errcode = '23514';
    end if;
  end if;

  new.title := l.title;
  new.type := l.type;
  new.total := case when coalesce(l.price, 0) = 0 then null else l.price * new.qty end;

  if l.type = 'place' then
    if new.day is null or new.day < (now() at time zone 'Africa/Kigali')::date then
      raise exception 'Choose the day you plan to visit (today or later).' using errcode = '23514';
    end if;
  else
    new.day := null;
  end if;

  if l.type = 'item' then
    if new.fulfilment is null then
      raise exception 'Choose delivery or pickup.' using errcode = '23514';
    end if;
  else
    new.fulfilment := null;
  end if;

  -- Capacity (events) and stock (items). One booking at a time per listing.
  lim := case l.type when 'event' then l.capacity when 'item' then l.stock end;
  if lim is not null then
    perform pg_advisory_xact_lock(hashtext('booking:' || l.id));
    taken := private.booked_qty(l.id);
    if taken + new.qty > lim then
      if lim - taken <= 0 then
        raise exception 'Sorry, it''s sold out.' using errcode = '23514';
      end if;
      raise exception 'Only % left. Choose fewer.', lim - taken using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before insert on public.bookings
  for each row execute function private.bookings_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Visitors cancel their own bookings (cancelled_at only).
-- ─────────────────────────────────────────────────────────────────────────────
revoke update on table public.bookings from authenticated;
grant update (cancelled_at) on table public.bookings to authenticated;

drop policy if exists "bookings: cancel own" on public.bookings;
create policy "bookings: cancel own" on public.bookings
  for update to authenticated
  using (user_id = (select auth.uid()) and cancelled_at is null)
  with check (user_id = (select auth.uid()) and cancelled_at is not null);

-- Non-admins can only cancel (not un-cancel), and the time is the database's.
create or replace function private.bookings_cancel_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or private.is_admin() then
    return new;
  end if;
  if old.cancelled_at is not null or new.cancelled_at is null then
    raise exception 'That booking can''t be changed.' using errcode = '42501';
  end if;
  new.cancelled_at := now();
  return new;
end;
$$;
revoke all on function private.bookings_cancel_guard() from public;

drop trigger if exists bookings_cancel_guard on public.bookings;
create trigger bookings_cancel_guard before update on public.bookings
  for each row execute function private.bookings_cancel_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Remember the status a listing had when it was taken down.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.listings add column if not exists status_before_removal text;

do $$ begin
  alter table public.listings add constraint listings_status_before_removal_valid
    check (status_before_removal is null or status_before_removal in ('draft', 'needs_fixes', 'pending_review', 'live', 'needs_photo'));
exception when duplicate_object then null;
end $$;

create or replace function private.listings_remember_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'removed' and old.status is distinct from 'removed' then
    new.status_before_removal := old.status;
  elsif old.status = 'removed' and new.status is distinct from 'removed' then
    new.status_before_removal := null;
  elsif new.status_before_removal is distinct from old.status_before_removal then
    new.status_before_removal := old.status_before_removal; -- only this trigger sets it
  end if;
  return new;
end;
$$;
revoke all on function private.listings_remember_status() from public;

drop trigger if exists listings_remember_status on public.listings;
create trigger listings_remember_status before update on public.listings
  for each row execute function private.listings_remember_status();

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Scraper runs: admins mark a stuck "running" run as failed.
-- ─────────────────────────────────────────────────────────────────────────────
grant update (status, finished_at, error) on table public.scrape_runs to authenticated;

drop policy if exists "scrape_runs: admins fail running" on public.scrape_runs;
create policy "scrape_runs: admins fail running" on public.scrape_runs
  for update to authenticated
  using ((select private.is_admin()) and status = 'running')
  with check ((select private.is_admin()) and status = 'failed');
