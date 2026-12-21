-- Site-wide analytics for the admin Analytics page: one call per date range
-- gives the daily trend, totals with each visitor counted once (not once per
-- listing), where visitors came from, their devices, and new accounts.
-- Read-only; admins only. Safe to run more than once.

create or replace function public.admin_site_analytics(from_ts timestamptz, to_ts timestamptz)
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
  if to_ts <= from_ts or to_ts - from_ts > interval '400 days' then
    raise exception 'Choose a range of up to 400 days.' using errcode = '22023';
  end if;

  with ev as (
    select e.*, (e.created_at at time zone 'Africa/Kigali')::date as kday
    from public.listing_events e
    where e.created_at >= from_ts and e.created_at < to_ts
  ), bk as (
    select (b.created_at at time zone 'Africa/Kigali')::date as kday
    from public.bookings b
    where b.cancelled_at is null and b.created_at >= from_ts and b.created_at < to_ts
  ), su as (
    select (p.created_at at time zone 'Africa/Kigali')::date as kday
    from public.profiles p
    where p.created_at >= from_ts and p.created_at < to_ts
  ), days as (
    select d::date as kday
    from generate_series((from_ts at time zone 'Africa/Kigali')::date,
                         ((to_ts - interval '1 microsecond') at time zone 'Africa/Kigali')::date,
                         interval '1 day') as g(d)
  ), first_seen as (
    -- A visitor's first event ever, to tell new visitors from returning ones.
    select e.session_id, min(e.created_at) as first_at
    from public.listing_events e
    where e.session_id in (select distinct session_id from ev)
    group by e.session_id
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'views',        (select count(*) from ev where kind = 'view'),
      'visitors',     (select count(distinct session_id) from ev),
      'new_visitors', (select count(*) from first_seen where first_at >= from_ts),
      'signed_in',    (select count(distinct user_id) from ev where user_id is not null),
      'clicks',       (select count(*) from ev where kind <> 'view'),
      'clickers',     (select count(distinct session_id) from ev where kind <> 'view'),
      'book_clicks',  (select count(*) from ev where kind = 'book_click'),
      'book_clickers',(select count(distinct session_id) from ev where kind = 'book_click'),
      'bookings',     (select count(*) from bk),
      'signups',      (select count(*) from su),
      'listings_seen',(select count(distinct listing_id) from ev where kind = 'view')
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'day', d.kday,
               'views',    (select count(*) from ev where ev.kday = d.kday and kind = 'view'),
               'visitors', (select count(distinct session_id) from ev where ev.kday = d.kday),
               'clicks',   (select count(*) from ev where ev.kday = d.kday and kind <> 'view'),
               'bookings', (select count(*) from bk where bk.kday = d.kday),
               'signups',  (select count(*) from su where su.kday = d.kday)
             ) order by d.kday), '[]'::jsonb)
      from days d
    ),
    -- Visitors (not events) per source and device: one busy browser can't skew it.
    'referrers', (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', n) order by n desc, k), '[]'::jsonb)
                  from (select coalesce(referrer, 'direct') as k, count(distinct session_id) as n from ev group by 1) r),
    'devices',   (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', n) order by n desc, k), '[]'::jsonb)
                  from (select device as k, count(distinct session_id) as n from ev group by 1) d),
    'kinds',     (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'count', n) order by n desc, k), '[]'::jsonb)
                  from (select kind as k, count(*) as n from ev group by 1) x)
  ) into result;
  return result;
end;
$$;

revoke all on function public.admin_site_analytics(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_site_analytics(timestamptz, timestamptz) to authenticated, service_role;
