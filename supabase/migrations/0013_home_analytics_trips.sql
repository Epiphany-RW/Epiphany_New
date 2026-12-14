-- Epiphany: editable homepage, listing analytics and "My trip".
--
-- Run after 0012_groq_provider.sql. Safe to run more than once.
-- Paste the whole file into Supabase > SQL Editor and press Run.
--
-- 1. public.home_sections: the rows and the carousel on the home page.
--    Anyone can read the enabled ones; only admins add, change or delete
--    them. Seeded (only when empty) with the three rows the home page showed
--    before, so nothing changes until an admin edits it.
-- 2. public.listing_events: views and clicks on listings. Nobody reads or
--    writes the table through the API. Visitors record events only through
--    public.track_listing_event (checked, de-duplicated, rate limited);
--    admins read them only through the admin_listing_* functions, operators
--    get counts for their own listings through owner_listing_stats, and the
--    home page gets per-listing view counts through listing_popularity.
-- 3. public.trips and public.trip_items: a visitor's trip plan, private to
--    its owner. public.get_shared_trip(token) shows a plan whose owner turned
--    on its read-only link: title, dates and live listings only, no account
--    details.
--
-- No existing rows are changed. The only rows added are the home_sections
-- seed below.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Homepage sections
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.home_sections (
  id             uuid primary key default gen_random_uuid(),
  position       integer not null default 0,
  enabled        boolean not null default true,
  -- featured: the big carousel at the top. row: a row of cards.
  kind           text not null default 'row' check (kind in ('featured', 'row')),
  title          text not null check (char_length(btrim(title)) between 1 and 80),
  subtitle       text check (subtitle is null or char_length(subtitle) <= 140),
  -- pick: the listings in listing_ids, in that order. auto: filled by rule.
  mode           text not null default 'auto' check (mode in ('pick', 'auto')),
  listing_ids    text[] not null default '{}' check (cardinality(listing_ids) <= 12),
  auto_type      text check (auto_type is null or auto_type in ('event', 'place', 'item')),
  auto_category  text check (auto_category is null or char_length(auto_category) <= 60),
  auto_sort      text not null default 'soonest' check (auto_sort in ('soonest', 'newest', 'popular')),
  max_items      integer not null default 8 check (max_items between 1 and 12),
  updated_at     timestamptz not null default now()
);

create index if not exists home_sections_position_idx on public.home_sections (position);

drop trigger if exists home_sections_touch on public.home_sections;
create trigger home_sections_touch before update on public.home_sections
  for each row execute function private.touch_updated_at();

revoke all on table public.home_sections from anon, authenticated;
grant select on table public.home_sections to anon, authenticated;
grant insert, update, delete on table public.home_sections to authenticated; -- admins only, see policies
grant all on table public.home_sections to service_role;

alter table public.home_sections enable row level security;

drop policy if exists "home_sections: public reads enabled" on public.home_sections;
create policy "home_sections: public reads enabled" on public.home_sections
  for select to anon
  using (enabled);

drop policy if exists "home_sections: read enabled, or admin" on public.home_sections;
create policy "home_sections: read enabled, or admin" on public.home_sections
  for select to authenticated
  using (enabled or (select private.is_admin()));

drop policy if exists "home_sections: admin insert" on public.home_sections;
create policy "home_sections: admin insert" on public.home_sections
  for insert to authenticated
  with check ((select private.is_admin()));

drop policy if exists "home_sections: admin update" on public.home_sections;
create policy "home_sections: admin update" on public.home_sections
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "home_sections: admin delete" on public.home_sections;
create policy "home_sections: admin delete" on public.home_sections
  for delete to authenticated
  using ((select private.is_admin()));

-- Seed: the home page as it was (web/src/components/DiscoverRows.tsx before
-- 0013): upcoming events soonest first, then places, then things to buy, up
-- to 10 each. "soonest" keeps places and items in their default order
-- (nearest first when the visitor shares their location). Only when the
-- table is empty, so running this again never brings back a deleted row.
insert into public.home_sections (position, kind, title, mode, auto_type, auto_sort, max_items)
select v.position, 'row', v.title, 'auto', v.auto_type, 'soonest', 10
from (values
  (0, 'Happening soon', 'event'),
  (1, 'Places to go', 'place'),
  (2, 'Things to buy', 'item')
) as v(position, title, auto_type)
where not exists (select 1 from public.home_sections);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Listing views and clicks
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.listing_events (
  id          bigint generated always as identity primary key,
  listing_id  text not null references public.listings (id) on delete cascade,
  kind        text not null check (kind in ('view', 'book_click', 'official_link', 'directions', 'share', 'save', 'contact')),
  -- Set by the database from the session; null for visitors who aren't signed in.
  user_id     uuid references public.profiles (id) on delete set null,
  -- A random id the browser keeps, so repeat views can be told apart.
  session_id  text not null check (char_length(session_id) between 16 and 64),
  -- Where the visit came from: a short name (whatsapp, google...) or a host. Never a full URL.
  referrer    text check (referrer is null or char_length(referrer) <= 100),
  device      text not null check (device in ('phone', 'tablet', 'desktop')),
  created_at  timestamptz not null default now()
);

create index if not exists listing_events_listing_time_idx on public.listing_events (listing_id, created_at);
create index if not exists listing_events_time_idx on public.listing_events (created_at);
-- De-duplication and the per-session rate limit look events up by session.
create index if not exists listing_events_session_idx on public.listing_events (session_id, created_at);
-- "Who viewed": events by signed-in people.
create index if not exists listing_events_user_idx on public.listing_events (user_id) where user_id is not null;

-- No direct access through the API at all: only the functions below.
revoke all on table public.listing_events from anon, authenticated;
grant all on table public.listing_events to service_role;
alter table public.listing_events enable row level security;
-- (No policies on purpose: with RLS on and no grants, anon and authenticated see nothing.)

-- Record one event. Never raises for a refused event: it just returns, so a
-- bad or repeated event can't break the page. Admins and the listing's own
-- operator aren't counted.
create or replace function public.track_listing_event(lid text, kind text, sid text, ref text, dev text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me    uuid := (select auth.uid());
  k     text := track_listing_event.kind;
  op_id uuid;
  r     text := nullif(left(btrim(coalesce(track_listing_event.ref, '')), 100), '');
begin
  if lid is null or sid is null or k is null or dev is null then return; end if;
  if k not in ('view', 'book_click', 'official_link', 'directions', 'share', 'save', 'contact') then return; end if;
  if dev not in ('phone', 'tablet', 'desktop') then return; end if;
  if char_length(sid) not between 16 and 64 then return; end if;

  -- Live listings only.
  select l.operator_id into op_id from public.listings l where l.id = lid and l.status = 'live';
  if not found then return; end if;

  if me is not null then
    if private.is_admin() then return; end if;
    if op_id is not null and op_id = me then return; end if;
    -- A deleted account with a stale session: count it as anonymous.
    if not exists (select 1 from public.profiles p where p.id = me) then me := null; end if;
  end if;

  -- At most 300 events per session per hour.
  if (select count(*) from public.listing_events e
      where e.session_id = sid and e.created_at > now() - interval '1 hour') >= 300 then
    return;
  end if;
  -- And at most 600 events per listing per hour from everyone, so a script that
  -- invents a new session id on every call can't flood one listing.
  if (select count(*) from public.listing_events e
      where e.listing_id = lid and e.created_at > now() - interval '1 hour') >= 600 then
    return;
  end if;

  -- One view per session and listing per 30 minutes; any repeat of the same
  -- kind within 10 seconds is a double tap.
  if exists (select 1 from public.listing_events e
             where e.session_id = sid and e.listing_id = lid and e.kind = k
               and e.created_at > now() - case when k = 'view' then interval '30 minutes' else interval '10 seconds' end) then
    return;
  end if;

  insert into public.listing_events (listing_id, kind, user_id, session_id, referrer, device)
  values (lid, k, me, sid, r, dev);
exception
  -- A listing deleted in the same moment, or anything else: drop the event quietly.
  when others then return;
end;
$$;
revoke all on function public.track_listing_event(text, text, text, text, text) from public;
grant execute on function public.track_listing_event(text, text, text, text, text) to anon, authenticated, service_role;

-- Views per live listing over the last 30 days, for the home page's
-- "Most popular" sort. Counts only.
create or replace function public.listing_popularity()
returns table (listing_id text, views bigint)
language sql
stable
security definer
set search_path = ''
as $$
  -- A rank (1 = least viewed), not the real counts: the public home only needs
  -- the order, and the numbers stay for admins and owners.
  select e.listing_id, (rank() over (order by count(distinct e.session_id)))::bigint
  from public.listing_events e
  join public.listings l on l.id = e.listing_id and l.status = 'live'
  where e.kind = 'view' and e.created_at > now() - interval '30 days'
  group by e.listing_id;
$$;
revoke all on function public.listing_popularity() from public;
grant execute on function public.listing_popularity() to anon, authenticated, service_role;

-- Admins: per listing between two moments. Every live listing is listed
-- (with zeros), plus any other listing that had events or bookings.
create or replace function public.admin_listing_stats(from_ts timestamptz, to_ts timestamptz)
returns table (
  id text, title text, type text, views bigint, unique_visitors bigint, signed_in_visitors bigint,
  book_clicks bigint, official_link bigint, directions bigint, shares bigint, saves bigint, contact bigint,
  bookings bigint, conversion numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  return query
  with ev as (
    select e.listing_id,
           count(*) filter (where e.kind = 'view')          as views,
           count(distinct e.session_id)                     as uv,
           count(distinct e.user_id)                        as siv,
           count(*) filter (where e.kind = 'book_click')    as book_clicks,
           count(*) filter (where e.kind = 'official_link') as official_link,
           count(*) filter (where e.kind = 'directions')    as directions,
           count(*) filter (where e.kind = 'share')         as shares,
           count(*) filter (where e.kind = 'save')          as saves,
           count(*) filter (where e.kind = 'contact')       as contact
    from public.listing_events e
    where e.created_at >= from_ts and e.created_at < to_ts
    group by e.listing_id
  ), bk as (
    select b.listing_id, count(*) as n
    from public.bookings b
    where b.cancelled_at is null and b.listing_id is not null
      and b.created_at >= from_ts and b.created_at < to_ts
    group by b.listing_id
  )
  select l.id, l.title, l.type,
         coalesce(ev.views, 0)::bigint, coalesce(ev.uv, 0)::bigint, coalesce(ev.siv, 0)::bigint,
         coalesce(ev.book_clicks, 0)::bigint, coalesce(ev.official_link, 0)::bigint, coalesce(ev.directions, 0)::bigint,
         coalesce(ev.shares, 0)::bigint, coalesce(ev.saves, 0)::bigint, coalesce(ev.contact, 0)::bigint,
         coalesce(bk.n, 0)::bigint,
         case when coalesce(ev.uv, 0) > 0 then round(coalesce(bk.n, 0)::numeric / ev.uv, 4) end
  from public.listings l
  left join ev on ev.listing_id = l.id
  left join bk on bk.listing_id = l.id
  where l.status = 'live' or ev.listing_id is not null or bk.listing_id is not null
  order by coalesce(ev.views, 0) desc, l.title;
end;
$$;
revoke all on function public.admin_listing_stats(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_listing_stats(timestamptz, timestamptz) to authenticated, service_role;

-- Admins: one listing's views and clicks per Kigali day (days with none included).
create or replace function public.admin_listing_daily(lid text, from_ts timestamptz, to_ts timestamptz)
returns table (day date, views bigint, clicks bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  if to_ts <= from_ts or to_ts - from_ts > interval '400 days' then
    raise exception 'Choose a range of up to 400 days.' using errcode = '22023';
  end if;
  return query
  select d.d::date,
         count(e.id) filter (where e.kind = 'view')::bigint,
         count(e.id) filter (where e.kind <> 'view')::bigint
  from generate_series((from_ts at time zone 'Africa/Kigali')::date,
                       ((to_ts - interval '1 microsecond') at time zone 'Africa/Kigali')::date,
                       interval '1 day') as d(d)
  left join public.listing_events e
    on e.listing_id = lid
   and e.created_at >= from_ts and e.created_at < to_ts
   and (e.created_at at time zone 'Africa/Kigali')::date = d.d::date
  group by d.d
  order by d.d;
end;
$$;
revoke all on function public.admin_listing_daily(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_listing_daily(text, timestamptz, timestamptz) to authenticated, service_role;

-- Admins: where one listing's visitors came from, on what device, and how
-- many visitors weren't signed in.
create or replace function public.admin_listing_breakdown(lid text, from_ts timestamptz, to_ts timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  result jsonb;
begin
  if not private.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  with ev as (
    select e.* from public.listing_events e
    where e.listing_id = lid and e.created_at >= from_ts and e.created_at < to_ts
  )
  select jsonb_build_object(
    'referrers', (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', n) order by n desc, k), '[]'::jsonb)
                  from (select coalesce(ev.referrer, 'direct') as k, count(*) as n from ev group by 1) r),
    'devices',   (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', n) order by n desc, k), '[]'::jsonb)
                  from (select ev.device as k, count(*) as n from ev group by 1) d),
    'anonymous_visitors', (select count(distinct ev.session_id) from ev where ev.user_id is null)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_listing_breakdown(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_listing_breakdown(text, timestamptz, timestamptz) to authenticated, service_role;

-- Admins: the signed-in people who viewed or clicked one listing.
create or replace function public.admin_listing_people(lid text, from_ts timestamptz, to_ts timestamptz)
returns table (user_id uuid, name text, email text, counts jsonb, last_seen timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  return query
  select p.id, p.name, p.email,
         (select jsonb_object_agg(c.kind, c.n)
            from (select e2.kind, count(*) as n from public.listing_events e2
                  where e2.listing_id = lid and e2.user_id = p.id
                    and e2.created_at >= from_ts and e2.created_at < to_ts
                  group by e2.kind) c),
         max(e.created_at)
  from public.listing_events e
  join public.profiles p on p.id = e.user_id
  where e.listing_id = lid and e.created_at >= from_ts and e.created_at < to_ts
  group by p.id, p.name, p.email
  order by max(e.created_at) desc
  limit 500;
end;
$$;
revoke all on function public.admin_listing_people(text, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_listing_people(text, timestamptz, timestamptz) to authenticated, service_role;

-- Operators: views and clicks on their own listings. Counts only, never who.
create or replace function public.owner_listing_stats(from_ts timestamptz, to_ts timestamptz)
returns table (id text, views bigint, clicks bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Sign in again to continue.' using errcode = '42501';
  end if;
  return query
  select l.id,
         count(e.id) filter (where e.kind = 'view')::bigint,
         count(e.id) filter (where e.kind <> 'view')::bigint
  from public.listings l
  left join public.listing_events e
    on e.listing_id = l.id and e.created_at >= from_ts and e.created_at < to_ts
  where l.operator_id = me
  group by l.id;
end;
$$;
revoke all on function public.owner_listing_stats(timestamptz, timestamptz) from public, anon;
grant execute on function public.owner_listing_stats(timestamptz, timestamptz) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Trips
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.trips (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title        text not null default 'My trip to Rwanda' check (char_length(btrim(title)) between 1 and 80),
  -- Arrival and departure, as Kigali dates.
  start_date   date,
  end_date     date,
  -- Set while the owner shares a read-only link.
  share_token  uuid unique,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint trips_dates_valid check (
    start_date is null or end_date is null
    or (end_date >= start_date and end_date - start_date <= 59)
  )
);

create index if not exists trips_user_idx on public.trips (user_id);

create table if not exists public.trip_items (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips (id) on delete cascade,
  listing_id  text not null references public.listings (id) on delete cascade,
  -- null = an idea, not scheduled yet.
  day         date,
  start_time  time,
  note        text not null default '' check (char_length(note) <= 200),
  position    integer not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists trip_items_trip_idx on public.trip_items (trip_id, day, position);
create index if not exists trip_items_listing_idx on public.trip_items (listing_id);

drop trigger if exists trips_touch on public.trips;
create trigger trips_touch before update on public.trips
  for each row execute function private.touch_updated_at();

-- The database decides the owner and keeps the size sensible: up to 20 trips
-- per person and 200 stops per trip.
create or replace function private.trips_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    return new; -- SQL editor and service role
  end if;
  if tg_op = 'INSERT' then
    new.user_id := me;
    new.created_at := now();
    if (select count(*) from public.trips t where t.user_id = me) >= 20 then
      raise exception 'You have too many trips. Delete one first.' using errcode = '23514';
    end if;
  else
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
revoke all on function private.trips_guard() from public;

drop trigger if exists trips_guard on public.trips;
create trigger trips_guard before insert or update on public.trips
  for each row execute function private.trips_guard();

create or replace function private.trip_items_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    if (select count(*) from public.trip_items i where i.trip_id = new.trip_id) >= 200 then
      raise exception 'A plan can hold up to 200 stops. Remove some first.' using errcode = '23514';
    end if;
  else
    -- An item stays in its trip.
    new.trip_id := old.trip_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
revoke all on function private.trip_items_guard() from public;

drop trigger if exists trip_items_guard on public.trip_items;
create trigger trip_items_guard before insert or update on public.trip_items
  for each row execute function private.trip_items_guard();

revoke all on table public.trips, public.trip_items from anon, authenticated;
grant select, insert, update, delete on table public.trips, public.trip_items to authenticated;
grant all on table public.trips, public.trip_items to service_role;

alter table public.trips enable row level security;
alter table public.trip_items enable row level security;

drop policy if exists "trips: owner reads" on public.trips;
create policy "trips: owner reads" on public.trips
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "trips: owner creates" on public.trips;
create policy "trips: owner creates" on public.trips
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "trips: owner updates" on public.trips;
create policy "trips: owner updates" on public.trips
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "trips: owner deletes" on public.trips;
create policy "trips: owner deletes" on public.trips
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Items follow their trip's owner.
drop policy if exists "trip_items: owner reads" on public.trip_items;
create policy "trip_items: owner reads" on public.trip_items
  for select to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_items.trip_id and t.user_id = (select auth.uid())));

drop policy if exists "trip_items: owner creates" on public.trip_items;
create policy "trip_items: owner creates" on public.trip_items
  for insert to authenticated
  with check (exists (select 1 from public.trips t where t.id = trip_items.trip_id and t.user_id = (select auth.uid())));

drop policy if exists "trip_items: owner updates" on public.trip_items;
create policy "trip_items: owner updates" on public.trip_items
  for update to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_items.trip_id and t.user_id = (select auth.uid())))
  with check (exists (select 1 from public.trips t where t.id = trip_items.trip_id and t.user_id = (select auth.uid())));

drop policy if exists "trip_items: owner deletes" on public.trip_items;
create policy "trip_items: owner deletes" on public.trip_items
  for delete to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_items.trip_id and t.user_id = (select auth.uid())));

-- A shared plan, by its link. Null when the link is off or unknown. Only live
-- listings appear; nothing about the owner is returned.
create or replace function public.get_shared_trip(token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'title', t.title,
    'start_date', t.start_date,
    'end_date', t.end_date,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'listing_id', i.listing_id, 'day', i.day, 'start_time', i.start_time,
               'note', i.note, 'position', i.position,
               'listing', to_jsonb(l) - 'operator_id' - 'check_result' - 'status_before_removal' - 'image_candidate'
             ) order by i.day nulls last, i.position)
      from public.trip_items i
      join public.listings l on l.id = i.listing_id and l.status = 'live'
      where i.trip_id = t.id
    ), '[]'::jsonb)
  )
  from public.trips t
  where t.share_token = get_shared_trip.token;
$$;
revoke all on function public.get_shared_trip(uuid) from public;
grant execute on function public.get_shared_trip(uuid) to anon, authenticated, service_role;
