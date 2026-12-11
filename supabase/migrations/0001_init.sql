-- Epiphany: first database setup for Supabase.
--
-- Safe to run more than once (everything uses "if not exists", "create or
-- replace" or "drop ... if exists" before "create").
-- Paste the whole file into Supabase > SQL Editor and press Run.
--
-- Access model (enforced here, never by the browser):
--   * Anyone (signed in or not) can read listings whose status is 'live'.
--   * Operators (people with a row in public.operators) create and edit their
--     own listings. The database fills in who owns a listing, the operator's
--     public contact details and the source; the browser can't set them.
--   * People see only their own bookings. An operator also sees bookings for
--     their own listings.
--   * Admins (profiles.role = 'admin') can read and change everything. The
--     role can only be changed from the SQL editor, never through the API.
--   * The scraper uses the service role key on a server. That key skips
--     row-level security, so it must never be put in the web app.
--
-- Prices are whole numbers in Rwandan francs (RWF).

-- Stop early if this is the old Lovable project, whose "bookings" table has a
-- different shape. See supabase/README.md, "Reusing the old project".
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'bookings')
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'code') then
    raise exception 'This project still has the old "bookings" table. Run: alter table public.bookings rename to bookings_old;  then run this file again.';
  end if;
end;
$$;

-- Helpers live in a schema that the Data API does not expose.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  name            text not null default '' check (char_length(name) <= 80),
  email           text,
  role            text not null default 'user' check (role in ('user', 'admin')),
  consent_at      timestamptz,
  consent_version text check (consent_version is null or char_length(consent_version) <= 40),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.operators (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  business      text not null check (char_length(btrim(business)) between 2 and 80),
  kinds         text[] not null default '{}'
                check (kinds <@ array['event', 'place', 'item']::text[] and cardinality(kinds) between 1 and 3),
  -- International format without "+", for example 250780000000.
  phone         text not null check (phone ~ '^[0-9]{9,15}$'),
  whatsapp      text check (whatsapp is null or whatsapp ~ '^[0-9]{9,15}$'),
  merchant_code text check (merchant_code is null or merchant_code ~ '^[0-9]{4,8}$'),
  since         timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.listings (
  id            text primary key
                default ('l-' || replace(gen_random_uuid()::text, '-', ''))
                check (id ~ '^[A-Za-z0-9_-]{3,64}$'),
  type          text not null check (type in ('event', 'place', 'item')),
  category      text not null default '' check (char_length(category) <= 60),
  title         text not null default '' check (char_length(title) <= 120),
  description   text not null default '' check (char_length(description) <= 5000),
  -- Photos are URLs (Storage bucket or the site's own /images). No data: URLs.
  image         text check (image is null or (char_length(image) <= 2048 and image !~* '^data:')),
  image_small   text check (image_small is null or (char_length(image_small) <= 2048 and image_small !~* '^data:')),
  photo_credit  jsonb check (photo_credit is null or jsonb_typeof(photo_credit) = 'object'),
  lat           double precision check (lat is null or lat between -90 and 90),
  lng           double precision check (lng is null or lng between -180 and 180),
  address       text check (address is null or char_length(address) <= 200),
  -- Events: start date and time.
  starts_at     timestamptz,
  -- RWF. 0 = free, null = not stated.
  price         integer check (price is null or price between 0 and 50000000),
  capacity      integer check (capacity is null or capacity >= 1),
  hours         text check (hours is null or char_length(hours) <= 200),
  price_range   text check (price_range is null or char_length(price_range) <= 60),
  stock         integer check (stock is null or stock >= 0),
  delivery      boolean not null default false,
  pickup        boolean not null default false,
  source        text not null default 'operator' check (source in ('operator', 'admin', 'scraped')),
  source_name   text check (source_name is null or char_length(source_name) <= 120),
  source_url    text check (source_url is null or char_length(source_url) <= 2048),
  status        text not null default 'draft'
                check (status in ('draft', 'needs_fixes', 'pending_review', 'live', 'removed')),
  -- Result of the automatic check: { "pass": bool, "fixes": [text] }.
  check_result  jsonb,
  operator_id   uuid references public.profiles (id) on delete set null,
  -- Public contact details shown on the listing, copied from public.operators
  -- by the database so the operators table itself can stay private.
  operator_name          text,
  operator_whatsapp      text,
  operator_merchant_code text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists listings_status_idx   on public.listings (status);
create index if not exists listings_operator_idx on public.listings (operator_id);
create index if not exists listings_live_idx     on public.listings (type, starts_at) where status = 'live';

-- Booking codes look like EP-7KQ2 (no I, O, 0 or 1, so they read clearly).
create or replace function private.booking_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'EP-' || string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
  from generate_series(1, 4);
$$;

create table if not exists public.bookings (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique default private.booking_code() check (code ~ '^EP-[A-Z0-9]{4}$'),
  listing_id  text references public.listings (id) on delete set null,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  -- Copied from the listing by the database when the booking is made.
  title       text not null default '',
  type        text not null check (type in ('event', 'place', 'item')),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  qty         integer not null default 1 check (qty between 1 and 50),
  day         date,
  fulfilment  text check (fulfilment is null or fulfilment in ('delivery', 'pickup')),
  note        text not null default '' check (char_length(note) <= 200),
  -- RWF, worked out by the database from the listing price.
  total       integer check (total is null or total >= 0),
  created_at  timestamptz not null default now()
);

create index if not exists bookings_user_idx    on public.bookings (user_id);
create index if not exists bookings_listing_idx on public.bookings (listing_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Helper: is the signed-in person an admin?
-- SECURITY DEFINER so policies can read profiles.role without recursion. It
-- only ever answers about the caller (auth.uid()), and lives in "private",
-- which the Data API does not expose.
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
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated, service_role;
revoke all on function private.booking_code() from public;
grant execute on function private.booking_code() to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Triggers
-- ─────────────────────────────────────────────────────────────────────────────

-- New sign-up -> profile row. Role is always 'user'. Name and consent come
-- from the sign-up form (user metadata); they are display data only and are
-- never used for access decisions.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, name, email, role, consent_at, consent_version)
  values (
    new.id,
    left(btrim(coalesce(nullif(meta ->> 'name', ''), nullif(meta ->> 'full_name', ''), split_part(new.email, '@', 1), '')), 80),
    new.email,
    'user',
    case when meta ->> 'consent' = 'true' then now() end,
    case when meta ->> 'consent' = 'true' then left(meta ->> 'consent_version', 40) end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
drop trigger if exists operators_touch on public.operators;
create trigger operators_touch before update on public.operators
  for each row execute function private.touch_updated_at();

-- Listings written by operators: fill in owner, contact details and source,
-- block changes to taken-down listings, and re-check a listing before it
-- goes live. Admins and the service role (scraper) are trusted as-is.
create or replace function private.listings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  me    uuid := (select auth.uid());
  op    public.operators;
  fixes text[] := '{}';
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

  if new.status in ('removed', 'pending_review') then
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

  -- Server copy of the key rules in web/src/lib/check.ts. The browser runs
  -- the full check first; this stops a tampered request from going live.
  if new.status = 'live' then
    if char_length(btrim(new.title)) not between 6 and 80 then fixes := array_append(fixes, 'Title must be 6 to 80 characters.'); end if;
    if char_length(btrim(new.description)) < 40 then fixes := array_append(fixes, 'Description must be at least 40 characters.'); end if;
    if btrim(new.category) = '' then fixes := array_append(fixes, 'Pick a category.'); end if;
    if new.image is null then fixes := array_append(fixes, 'Add a photo.'); end if;
    if new.lat is null or new.lng is null or coalesce(btrim(new.address), '') = '' then fixes := array_append(fixes, 'Set the location.'); end if;
    if new.type = 'event' then
      if new.starts_at is null or new.starts_at < now() then fixes := array_append(fixes, 'Events need an upcoming date.'); end if;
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

drop trigger if exists listings_guard on public.listings;
create trigger listings_guard before insert or update on public.listings
  for each row execute function private.listings_guard();

-- When an operator edits their profile, update the contact details shown on
-- their listings (taken-down listings are left alone).
create or replace function private.operators_sync_listings()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.listings
     set operator_name = new.business,
         operator_whatsapp = new.whatsapp,
         operator_merchant_code = new.merchant_code
   where operator_id = new.user_id
     and status <> 'removed';
  return new;
end;
$$;

drop trigger if exists operators_sync_listings on public.operators;
create trigger operators_sync_listings after insert or update on public.operators
  for each row execute function private.operators_sync_listings();

-- Bookings: the database sets who booked, copies the title and type, works
-- out the total from the listing price and checks the listing is live.
create or replace function private.bookings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  l  public.listings;
begin
  new.created_at := now();
  if me is not null and not private.is_admin() then
    new.user_id := me;
  end if;

  select * into l from public.listings where id = new.listing_id;
  if not found or l.status <> 'live' then
    raise exception 'This listing isn''t taking bookings right now.' using errcode = '23514';
  end if;

  new.title := l.title;
  new.type := l.type;
  new.total := case when coalesce(l.price, 0) = 0 then null else l.price * new.qty end;

  if l.type = 'place' then
    if new.day is null or new.day < current_date then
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

  return new;
end;
$$;

drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before insert on public.bookings
  for each row execute function private.bookings_guard();

-- ─────────────────────────────────────────────────────────────────────────────
-- Data API access (table level). Start from nothing, then grant only what the
-- app needs. Row-level security below decides which rows.
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on table public.profiles, public.operators, public.listings, public.bookings from anon, authenticated;

grant select on table public.profiles to authenticated;
-- People can change their own name and consent, never their role or email.
grant update (name, consent_at, consent_version) on table public.profiles to authenticated;

grant select, insert, update, delete on table public.operators to authenticated;

grant select on table public.listings to anon;
grant select, insert, update, delete on table public.listings to authenticated;

grant select, insert on table public.bookings to authenticated;
grant update, delete on table public.bookings to authenticated; -- admins only, see policies

grant all on table public.profiles, public.operators, public.listings, public.bookings to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Row-level security
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.profiles  enable row level security;
alter table public.operators enable row level security;
alter table public.listings  enable row level security;
alter table public.bookings  enable row level security;

-- profiles
drop policy if exists "profiles: read own or admin" on public.profiles;
create policy "profiles: read own or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- operators
drop policy if exists "operators: read own or admin" on public.operators;
create policy "operators: read own or admin" on public.operators
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "operators: create own" on public.operators;
create policy "operators: create own" on public.operators
  for insert to authenticated
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "operators: update own or admin" on public.operators;
create policy "operators: update own or admin" on public.operators
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "operators: delete own or admin" on public.operators;
create policy "operators: delete own or admin" on public.operators
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- listings
drop policy if exists "listings: public reads live" on public.listings;
create policy "listings: public reads live" on public.listings
  for select to anon
  using (status = 'live');

drop policy if exists "listings: read live, own, or admin" on public.listings;
create policy "listings: read live, own, or admin" on public.listings
  for select to authenticated
  using (status = 'live' or operator_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "listings: operators create own" on public.listings;
create policy "listings: operators create own" on public.listings
  for insert to authenticated
  with check (
    (select private.is_admin())
    or (
      operator_id = (select auth.uid())
      and exists (select 1 from public.operators o where o.user_id = (select auth.uid()))
    )
  );

drop policy if exists "listings: operators update own" on public.listings;
create policy "listings: operators update own" on public.listings
  for update to authenticated
  using (operator_id = (select auth.uid()) or (select private.is_admin()))
  with check (operator_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "listings: operators delete own" on public.listings;
create policy "listings: operators delete own" on public.listings
  for delete to authenticated
  using ((operator_id = (select auth.uid()) and status <> 'removed') or (select private.is_admin()));

-- bookings
drop policy if exists "bookings: read own, own listings, or admin" on public.bookings;
create policy "bookings: read own, own listings, or admin" on public.bookings
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or exists (
      select 1 from public.listings l
      where l.id = bookings.listing_id and l.operator_id = (select auth.uid())
    )
  );

drop policy if exists "bookings: create own" on public.bookings;
create policy "bookings: create own" on public.bookings
  for insert to authenticated
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "bookings: admin update" on public.bookings;
create policy "bookings: admin update" on public.bookings
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "bookings: admin delete" on public.bookings;
create policy "bookings: admin delete" on public.bookings
  for delete to authenticated
  using ((select private.is_admin()));

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage: listing photos
-- Public read (photos appear on public listings). Signed-in people upload only
-- into a folder named after their own user id: <user id>/<file>.
-- ─────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "listing-photos: upload own folder" on storage.objects;
create policy "listing-photos: upload own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "listing-photos: read own folder" on storage.objects;
create policy "listing-photos: read own folder" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'listing-photos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

drop policy if exists "listing-photos: replace own" on storage.objects;
create policy "listing-photos: replace own" on storage.objects
  for update to authenticated
  using (bucket_id = 'listing-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'listing-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "listing-photos: delete own or admin" on storage.objects;
create policy "listing-photos: delete own or admin" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'listing-photos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- Seed: 5 real places (same as web/src/data/listings.json).
-- Photos are from Wikimedia Commons; the credit and licence are kept with
-- each one and shown on the listing. Images are served by the web app from
-- /images/places/. Opening hours and prices are left empty on purpose: we
-- have not confirmed them.
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.listings
  (id, type, category, title, description, image, image_small, photo_credit, lat, lng, address, price, source, status)
values
  ('p-kgm', 'place', 'History & memorials', 'Kigali Genocide Memorial', 'Memorial and museum in Gisozi, Kigali, and the final resting place of more than 250,000 victims of the 1994 Genocide against the Tutsi. Check opening hours and visiting guidance with the memorial before you go.', '/images/places/kgm.webp', '/images/places/kgm-640.webp', '{"author":"Fanny Schertzer","license":"CC BY-SA 3.0","licenseUrl":"http://creativecommons.org/licenses/by-sa/3.0/","sourceUrl":"https://commons.wikimedia.org/wiki/File:Kigali_Memorial_Centre_3.jpg"}'::jsonb, -1.9306, 30.0606, 'Gisozi, Kigali', null, 'admin', 'live'),
  ('p-vnp', 'place', 'Nature & parks', 'Volcanoes National Park', 'National park in Musanze District, in the Virunga volcanoes, home to mountain gorillas and golden monkeys. Trekking needs a permit booked in advance through the Rwanda Development Board.', '/images/places/vnp.webp', '/images/places/vnp-640.webp', '{"author":"Nina R","license":"CC BY 2.0","licenseUrl":"https://creativecommons.org/licenses/by/2.0","sourceUrl":"https://commons.wikimedia.org/wiki/File:Volcanoes_National_Park_Rwanda.jpg"}'::jsonb, -1.4313, 29.5919, 'Kinigi, Musanze', null, 'admin', 'live'),
  ('p-kivu', 'place', 'Day trips', 'Lake Kivu at Rubavu', 'One of Africa''s Great Lakes, on Rwanda''s border with the DR Congo. The lakeshore at Rubavu (Gisenyi) has beaches, boat trips and walks along the water.', '/images/places/kivu.webp', '/images/places/kivu-640.webp', '{"author":"Davyimage","license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0","sourceUrl":"https://commons.wikimedia.org/wiki/File:Gisenyi_view_at_kivu_lac.jpg"}'::jsonb, -1.695, 29.258, 'Rubavu', null, 'admin', 'live'),
  ('p-inema', 'place', 'Museums & galleries', 'Inema Arts Center', 'Contemporary art centre in Kacyiru, Kigali, showing and selling work by Rwandan artists.', '/images/places/inema.webp', '/images/places/inema-640.webp', '{"author":"Jim Joel","license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0","sourceUrl":"https://commons.wikimedia.org/wiki/File:Inema_Art_Center.jpg"}'::jsonb, -1.9441, 30.0905, 'Kacyiru, Kigali', null, 'admin', 'live'),
  ('p-kimironko', 'place', 'Markets', 'Kimironko Market', 'One of Kigali''s biggest markets, in Gasabo District: fresh produce, kitenge fabric, tailors and crafts under one roof.', '/images/places/kimironko.webp', '/images/places/kimironko-640.webp', '{"author":"Hanay","license":"CC BY-SA 3.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/3.0","sourceUrl":"https://commons.wikimedia.org/wiki/File:%D7%94%D7%A9%D7%95%D7%A7_%D7%94%D7%9E%D7%A8%D7%9B%D7%96%D7%99_%D7%A7%D7%99%D7%9E%D7%99%D7%A8%D7%95%D7%A0%D7%A7%D7%95_%D7%91%D7%A7%D7%99%D7%92%D7%90%D7%9C%D7%99_%D7%91%D7%99%D7%A8%D7%AA_%D7%A8%D7%95%D7%90%D7%A0%D7%93%D7%94_(15).jpg"}'::jsonb, -1.9496, 30.126, 'Kimironko, Kigali', null, 'admin', 'live')
on conflict (id) do nothing;
