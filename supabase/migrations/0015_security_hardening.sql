-- Epiphany: security hardening after the December 2026 audit.
--
-- Run after 0014_site_analytics.sql. Safe to run more than once.
-- Tested locally with supabase/tests/0015_security_hardening_test.sql.
--
-- 1. Bookings: per-person limits on top of the 50-per-booking cap.
--      * at most 5 active bookings and 20 places/items in total per listing
--        (20 is the most the booking form offers in one go),
--      * at most 10 new bookings per hour (cancelled ones count too).
--    "Active" = not cancelled; for places only visits from today on, for
--    items only orders from the last 30 days. Admins are not limited.
-- 2. Photo uploads (storage bucket listing-photos): only operators and admins,
--    not while suspended, at most 30 uploads an hour and 300 files per person.
-- 3. View and click tracking: at most 10,000 events an hour across all
--    listings, and events older than 400 days (the longest range the admin
--    analytics can show) are deleted a little at a time while tracking.
--    pg_cron isn't enabled on the project, so there's no scheduled job.
-- 4. No photo swaps after approval:
--      * the storage "replace own" (update) policy is dropped; the app uploads
--        with upsert: false, always to a new file name,
--      * only admins can delete photos, so a file can't be deleted and
--        uploaded again under the same name (the app never deletes photos),
--      * operators' listing photos (image, image_small) must be a file they
--        uploaded to this project's listing-photos/<their user id>/ folder.
--        The project's public photo address is kept in private.settings.
-- 5. Listing columns: signed-out visitors get only what the public pages
--    show (no owner id, WhatsApp number or MoMo code); signed-in people also
--    get the contact and booking details but not the internal columns
--    check_result, image_candidate and status_before_removal. Owners and
--    admins read those through public.listing_internals(). The service role
--    (scraper, Edge Functions) keeps full access.
--    NOTE: a column added to listings later is invisible to anon and
--    authenticated until it is added to the grants below.
--    Shared trips opened while signed out no longer include operator contacts.
-- 6. Non-admins can't fake the automatic check: listings_guard sets
--    check_result itself and ignores image_candidate. source_url, photo credit
--    links and image_candidate links must be https (two live photo credits
--    with http://creativecommons.org links are switched to https first).

-- ─────────────────────────────────────────────────────────────────────────────
-- Settings only the database reads
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists private.settings (
  key   text primary key,
  value text not null
);
alter table private.settings enable row level security;
revoke all on table private.settings from public, anon, authenticated, service_role;

-- The public address of this project's listing-photos bucket. Another project
-- (staging, local) must change this row, or operators can't post photos:
--   update private.settings set value = '<SUPABASE_URL>/storage/v1/object/public/listing-photos/' where key = 'photo_base_url';
insert into private.settings (key, value)
values ('photo_base_url', 'https://gdckwjngtdbfavdfxwxr.supabase.co/storage/v1/object/public/listing-photos/')
on conflict (key) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Bookings guard (0011 version plus the per-person limits)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.bookings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  me       uuid := (select auth.uid());
  l        record;
  ends     timestamptz;
  lim      integer;
  taken    integer;
  today    date := (now() at time zone 'Africa/Kigali')::date;
  n_hour   integer;
  n_active integer;
  q_active integer;
begin
  new.created_at := now();
  new.cancelled_at := null;
  if me is not null and not private.is_admin() then
    new.user_id := me;
  end if;

  -- Named columns, not *: this runs as the person booking, who can't read the
  -- internal columns (see section 5).
  select x.id, x.status, x.operator_id, x.type, x.title, x.price, x.starts_at, x.ends_at, x.capacity, x.stock
    into l
    from public.listings x where x.id = new.listing_id;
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
    if new.day is null or new.day < today then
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

  -- Per-person limits (not for admins or the service role). One booking at a
  -- time per person, so two quick requests can't both slip under a limit.
  if me is not null and not private.is_admin() then
    perform pg_advisory_xact_lock(hashtext('booking-user:' || me::text));

    select count(*) into n_hour
    from public.bookings b
    where b.user_id = me and b.created_at > now() - interval '1 hour';
    if n_hour >= 10 then
      raise exception 'You''ve made a lot of bookings in the last hour. Wait a while, then try again.' using errcode = '23514';
    end if;

    select count(*), coalesce(sum(b.qty), 0) into n_active, q_active
    from public.bookings b
    where b.user_id = me and b.listing_id = l.id and b.cancelled_at is null
      and (b.day is null or b.day >= today)
      and (l.type <> 'item' or b.created_at > now() - interval '30 days');
    if n_active >= 5 then
      raise exception 'You already have 5 bookings for this. Cancel one before booking again.' using errcode = '23514';
    end if;
    if q_active + new.qty > 20 then
      if q_active = 0 then
        raise exception 'You can book up to 20 for this. Choose fewer.' using errcode = '23514';
      end if;
      raise exception 'You can book up to 20 for this in total, and you already have %. Choose fewer.', q_active using errcode = '23514';
    end if;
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
-- New functions get EXECUTE for anon and authenticated by default on Supabase;
-- trigger functions need none (it's checked when the trigger is created).
revoke all on function private.bookings_guard() from public, anon, authenticated;

-- The limits look bookings up by person and listing.
create index if not exists bookings_user_listing_idx on public.bookings (user_id, listing_id);
create index if not exists bookings_user_created_idx on public.bookings (user_id, created_at);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2 + 4. Storage policies for listing-photos
-- ─────────────────────────────────────────────────────────────────────────────

-- May the signed-in person upload a photo now? Admins yes; otherwise an
-- operator who isn't suspended and is under 30 uploads this hour and 300
-- files in all. SECURITY DEFINER: counts files the caller can't all see.
create or replace function private.can_upload_photo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then false
    when private.is_admin() then true
    else exists (select 1 from public.operators o where o.user_id = (select auth.uid()))
         and not private.is_suspended()
         -- name >= 'uid/' and < 'uid0' is "starts with uid/" and uses the (bucket_id, name) index.
         and (select count(*) from (
                select 1 from storage.objects s
                where s.bucket_id = 'listing-photos'
                  and s.name >= (select auth.uid())::text || '/' and s.name < (select auth.uid())::text || '0'
                limit 300) t) < 300
         and (select count(*) from (
                select 1 from storage.objects s
                where s.bucket_id = 'listing-photos'
                  and s.name >= (select auth.uid())::text || '/' and s.name < (select auth.uid())::text || '0'
                  and s.created_at > now() - interval '1 hour'
                limit 30) t) < 30
  end;
$$;
revoke all on function private.can_upload_photo() from public, anon;
grant execute on function private.can_upload_photo() to authenticated, service_role;

drop policy if exists "listing-photos: upload own folder" on storage.objects;
create policy "listing-photos: upload own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.can_upload_photo())
  );

-- No replacing a file in place (the app never does; it always uploads a new name).
drop policy if exists "listing-photos: replace own" on storage.objects;

-- Only admins delete photos, so nobody can delete an approved photo and upload
-- different content under the same name.
drop policy if exists "listing-photos: delete own or admin" on storage.objects;
drop policy if exists "listing-photos: admins delete" on storage.objects;
create policy "listing-photos: admins delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'listing-photos' and (select private.is_admin()));

-- Is this photo address a file the person uploaded to this project's bucket?
create or replace function private.is_own_photo(url text, uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  base text := (select s.value from private.settings s where s.key = 'photo_base_url');
  path text;
begin
  if url is null or uid is null or base is null or left(url, char_length(base)) <> base then
    return false;
  end if;
  path := substr(url, char_length(base) + 1);
  if path !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,200}$' or split_part(path, '/', 1) <> uid::text then
    return false;
  end if;
  return exists (select 1 from storage.objects o where o.bucket_id = 'listing-photos' and o.name = path);
end;
$$;
revoke all on function private.is_own_photo(text, uuid) from public, anon;
grant execute on function private.is_own_photo(text, uuid) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4 + 6. Listings guard (live version, plus photo paths and the check result)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.listings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  me      uuid := (select auth.uid());
  op      public.operators;
  fixes   text[] := '{}';
  waiting constant jsonb := jsonb_build_object(
    'pass', true, 'fixes', '[]'::jsonb, 'flags', jsonb_build_array('Waiting for the automatic check.'));
  -- What the app records when the moderate function can't be reached (MODERATION_DOWN in store-core.ts).
  down    constant jsonb := jsonb_build_object(
    'pass', true, 'fixes', '[]'::jsonb, 'flags', jsonb_build_array('Automatic check unavailable'));
begin
  new.updated_at := now();
  if tg_op = 'INSERT' and new.created_at is null then
    new.created_at := now();
  end if;

  if me is null or private.is_admin() then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'removed' then
      raise exception 'This listing was taken down by Epiphany. Contact us if you think that was a mistake.'
        using errcode = '42501';
    end if;
    new.id := old.id;
    new.created_at := old.created_at;
  else
    new.created_at := now();
  end if;

  if new.status = 'removed' then
    raise exception 'You can''t set that status on a listing.' using errcode = '42501';
  end if;

  select * into op from public.operators where user_id = me;
  if not found then
    raise exception 'Set up your operator profile before posting.' using errcode = '42501';
  end if;

  new.operator_id := me;
  new.operator_name := op.business;
  new.operator_whatsapp := op.whatsapp;
  new.operator_merchant_code := op.merchant_code;
  new.source := 'operator';
  new.source_name := null;
  new.source_url := null;
  new.photo_credit := null;

  -- Nested update from the operator-profile sync below: content unchanged.
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  -- Photos must be files this person uploaded to this project (checked when
  -- they change, so an older photo set by an admin can stay).
  if new.image is not null and (tg_op = 'INSERT' or new.image is distinct from old.image)
     and not private.is_own_photo(new.image, me) then
    raise exception 'Upload the photo from your device in the listing form. Photos from other sites can''t be used.'
      using errcode = '42501';
  end if;
  if new.image_small is not null and (tg_op = 'INSERT' or new.image_small is distinct from old.image_small)
     and not private.is_own_photo(new.image_small, me) then
    raise exception 'Upload the photo from your device in the listing form. Photos from other sites can''t be used.'
      using errcode = '42501';
  end if;

  -- Only admins (and the scraper) set a candidate photo.
  new.image_candidate := case when tg_op = 'UPDATE' then old.image_candidate end;

  -- The check result is the server's: the moderate function and admins set it.
  if tg_op = 'UPDATE' and new.status = old.status and new.check_result is not distinct from old.check_result then
    null; -- unchanged
  elsif new.status = 'pending_review' then
    if new.check_result is distinct from down then
      new.check_result := waiting;
    end if;
  elsif new.status = 'live' then
    -- listings_moderation_gate (next) keeps an unchanged live listing live and
    -- sends anything else to review with the waiting note.
    new.check_result := case when tg_op = 'UPDATE' and old.status = 'live' then old.check_result else waiting end;
  elsif new.status = 'needs_photo' then
    new.check_result := case when tg_op = 'UPDATE' then old.check_result end;
  else
    -- draft / needs_fixes: what the browser's check asked the owner to fix,
    -- shown only to them. Never a pass, never flags for the review queue.
    new.check_result := jsonb_build_object(
      'pass', false,
      'fixes', coalesce((
        select jsonb_agg(left(f, 300))
        from (select f from jsonb_array_elements_text(
                case when jsonb_typeof(new.check_result -> 'fixes') = 'array' then new.check_result -> 'fixes' else '[]'::jsonb end) f
              limit 20) s), '[]'::jsonb),
      'flags', '[]'::jsonb);
  end if;

  -- Server copy of the key rules in web/src/lib/check.ts. The browser runs
  -- the full check first; this stops a tampered request from going live.
  if new.status = 'live' then
    if char_length(btrim(new.title)) not between 6 and 80 then fixes := array_append(fixes, 'Title must be 6 to 80 characters.'); end if;
    if char_length(btrim(new.description)) < 40 then fixes := array_append(fixes, 'Description must be at least 40 characters.'); end if;
    if btrim(new.category) = '' then fixes := array_append(fixes, 'Pick a category.'); end if;
    if new.image is null then fixes := array_append(fixes, 'Add a photo.'); end if;
    if not (new.type = 'item' and coalesce(new.delivery, false)) and (new.lat is null or new.lng is null or coalesce(btrim(new.address), '') = '') then fixes := array_append(fixes, 'Set the location.'); end if;
    if new.type = 'event' then
      if new.starts_at is null or coalesce(new.ends_at, new.starts_at) < now() then fixes := array_append(fixes, 'Events need an upcoming date.'); end if;
      if new.price is null then fixes := array_append(fixes, 'Say whether the event is free or enter the price.'); end if;
    elsif new.type = 'place' then
      if coalesce(btrim(new.hours), '') = '' then fixes := array_append(fixes, 'Add opening hours.'); end if;
      if new.price_range is null then fixes := array_append(fixes, 'Choose a price range.'); end if;
    elsif new.type = 'item' then
      if coalesce(new.price, 0) <= 0 then fixes := array_append(fixes, 'Add a price in RWF.'); end if;
      if coalesce(new.stock, 0) < 1 then fixes := array_append(fixes, 'Stock must be at least 1.'); end if;
      if not (new.delivery or new.pickup) then fixes := array_append(fixes, 'Choose delivery, pickup or both.'); end if;
    end if;
    if cardinality(fixes) > 0 then
      raise exception '%', 'This listing isn''t ready to go live: ' || array_to_string(fixes, ' ')
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;
revoke all on function private.listings_guard() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. https only for links stored on listings
-- ─────────────────────────────────────────────────────────────────────────────
-- Two live admin listings credit a licence with an http:// Creative Commons
-- link; the same page is served over https.
update public.listings
   set photo_credit = jsonb_set(photo_credit, '{licenseUrl}', to_jsonb('https://' || substr(photo_credit ->> 'licenseUrl', 8)))
 where photo_credit ->> 'licenseUrl' like 'http://creativecommons.org/%';

do $$ begin
  alter table public.listings add constraint listings_source_url_https
    check (source_url is null or source_url ~ '^https://') not valid;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter table public.listings add constraint listings_photo_credit_https
    check (photo_credit is null or (
      coalesce(photo_credit ->> 'sourceUrl', 'https://') ~ '^https://'
      and coalesce(photo_credit ->> 'licenseUrl', 'https://') ~ '^https://')) not valid;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter table public.listings add constraint listings_image_candidate_https
    check (image_candidate is null or coalesce(image_candidate ->> 'url', 'https://') ~ '^https://') not valid;
exception when duplicate_object then null;
end $$;
-- Fails (and rolls the whole file back) if any row still has another kind of link.
alter table public.listings validate constraint listings_source_url_https;
alter table public.listings validate constraint listings_photo_credit_https;
alter table public.listings validate constraint listings_image_candidate_https;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Who can read which listing columns
-- ─────────────────────────────────────────────────────────────────────────────
-- Revoking the table-wide SELECT also drops any column grants, so this can run again.
revoke select on table public.listings from anon, authenticated;

-- Signed out: what the home, explore and search pages and the cards show.
-- Keep in step with PUBLIC_COLS in web/src/lib/store-remote.ts.
grant select (id, type, category, title, description, image, image_small, photo_credit, lat, lng, address,
              starts_at, ends_at, price, hours, price_range, source, source_name, source_url,
              operator_name, status, created_at)
  on table public.listings to anon;

-- Signed in: also booking details and the operator's contacts, but not the
-- internal columns (check_result, image_candidate, status_before_removal).
-- Keep in step with MEMBER_COLS in web/src/lib/store-remote.ts.
grant select (id, type, category, title, description, image, image_small, photo_credit, lat, lng, address,
              starts_at, ends_at, price, hours, price_range, source, source_name, source_url,
              operator_name, status, created_at,
              capacity, stock, delivery, pickup, booking_url, booking_note,
              operator_id, operator_whatsapp, operator_merchant_code, updated_at)
  on table public.listings to authenticated;

-- The internal columns, for the people who need them: an owner gets the check
-- result of their own listings (the fixes and notes they're shown); admins get
-- everything. only_id null = all of them.
create or replace function public.listing_internals(only_id text default null)
returns table (id text, check_result jsonb, image_candidate jsonb, status_before_removal text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id,
         l.check_result,
         case when a.admin then l.image_candidate end,
         case when a.admin then l.status_before_removal end
  from public.listings l
  cross join (select private.is_admin() as admin) a
  where (only_id is null or l.id = only_id)
    and (a.admin or (l.operator_id = (select auth.uid()) and (select auth.uid()) is not null));
$$;
revoke all on function public.listing_internals(text) from public, anon;
grant execute on function public.listing_internals(text) to authenticated, service_role;

-- Shared trips: operator contacts only for signed-in people, as on the site.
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
                          - case when (select auth.uid()) is null
                                 then array['operator_whatsapp', 'operator_merchant_code'] else '{}'::text[] end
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

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Tracking: a cap across all listings, and old events cleaned up
-- ─────────────────────────────────────────────────────────────────────────────
-- Deletes up to 1000 events older than 400 days (oldest first). Called now and
-- then by track_listing_event; can also be run by hand in the SQL editor.
create or replace function private.prune_listing_events()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.listing_events
    where id in (select e.id from public.listing_events e
                 where e.created_at < now() - interval '400 days'
                 order by e.created_at limit 1000)
    returning 1
  )
  select count(*)::integer from gone;
$$;
revoke all on function private.prune_listing_events() from public, anon, authenticated;
grant execute on function private.prune_listing_events() to service_role;

create or replace function public.track_listing_event(lid text, kind text, sid text, ref text, dev text)
returns void
language plpgsql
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

  -- And at most 10,000 events an hour across all listings, so spreading a
  -- flood over many listings can't fill the database either.
  if (select count(*) from (select 1 from public.listing_events e
                            where e.created_at > now() - interval '1 hour' limit 10000) s) >= 10000 then
    return;
  end if;

  insert into public.listing_events (listing_id, kind, user_id, session_id, referrer, device)
  values (lid, k, me, sid, r, dev);

  -- About one call in 200 also clears out a batch of events older than 400 days.
  if random() < 0.005 then
    perform private.prune_listing_events();
  end if;
exception
  -- A listing deleted in the same moment, or anything else: drop the event quietly.
  when others then return;
end;
$$;
revoke all on function public.track_listing_event(text, text, text, text, text) from public;
grant execute on function public.track_listing_event(text, text, text, text, text) to anon, authenticated, service_role;
