-- Tests for 0015_security_hardening.sql. LOCAL DATABASE ONLY: never run this
-- against production (it creates users, listings, bookings and files).
--
-- Needs a database with migrations 0001..0015 applied and the Supabase roles
-- (anon, authenticated, service_role), auth.uid() and storage.objects.
-- Run with psql; every check prints "PASS <name>" or "FAIL <name> -> why":
--   psql -X -q -f supabase/tests/0015_security_hardening_test.sql 2>&1 | grep -E "PASS|FAIL"
--
-- Who's who (fixed ids):
--   ...0a admin, ...01 user, ...02 user (hourly limit), ...03 operator,
--   ...04 operator (upload rate), ...05 operator (file total), ...06 suspended operator

\set ON_ERROR_STOP 1
set client_min_messages = notice;

-- ── Helpers ──────────────────────────────────────────────────────────────────
drop schema if exists tests cascade;
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Act as someone: null = signed out (anon), 'service' = service role.
create function tests.act(who text) returns void language plpgsql as $$
begin
  if who is null then
    perform set_config('request.jwt.claims', '{"role":"anon"}', false);
    perform set_config('role', 'anon', false);
  elsif who = 'service' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', false);
    perform set_config('role', 'service_role', false);
  else
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, false);
    perform set_config('role', 'authenticated', false);
  end if;
end $$;

create function tests.ok(label text, q text) returns void language plpgsql as $$
begin
  execute q;
  raise notice 'PASS %', label;
exception when others then
  raise notice 'FAIL % -> %', label, sqlerrm;
end $$;

create function tests.err(label text, q text, pattern text) returns void language plpgsql as $$
begin
  execute q;
  raise notice 'FAIL % -> no error', label;
exception when others then
  if sqlerrm ~* pattern then raise notice 'PASS % (%)', label, sqlerrm;
  else raise notice 'FAIL % -> %', label, sqlerrm; end if;
end $$;

create function tests.eq(label text, q text, expected text) returns void language plpgsql as $$
declare got text;
begin
  execute q into got;
  if got is not distinct from expected then raise notice 'PASS %', label;
  else raise notice 'FAIL % -> got %, expected %', label, coalesce(got, 'null'), coalesce(expected, 'null'); end if;
exception when others then
  raise notice 'FAIL % -> %', label, sqlerrm;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ── Fixtures (as postgres: no auth.uid(), so guards let it through) ─────────
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@test.invalid'),
  ('00000000-0000-0000-0000-000000000001', 'user@test.invalid'),
  ('00000000-0000-0000-0000-000000000002', 'user2@test.invalid'),
  ('00000000-0000-0000-0000-000000000003', 'op@test.invalid'),
  ('00000000-0000-0000-0000-000000000004', 'op2@test.invalid'),
  ('00000000-0000-0000-0000-000000000005', 'op3@test.invalid'),
  ('00000000-0000-0000-0000-000000000006', 'suspended@test.invalid');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a';
update public.profiles set suspended = true where id = '00000000-0000-0000-0000-000000000006';
insert into public.operators (user_id, business, kinds, phone, whatsapp, merchant_code) values
  ('00000000-0000-0000-0000-000000000003', 'Test Op', '{event,place,item}', '250780000003', '250780000003', '123456'),
  ('00000000-0000-0000-0000-000000000004', 'Test Op 2', '{event}', '250780000004', null, null),
  ('00000000-0000-0000-0000-000000000005', 'Test Op 3', '{event}', '250780000005', null, null),
  ('00000000-0000-0000-0000-000000000006', 'Suspended Op', '{event}', '250780000006', null, null);

insert into public.listings (id, type, category, title, description, status, operator_id, operator_name, operator_whatsapp, operator_merchant_code,
                             starts_at, capacity, price, hours, price_range, stock, delivery, lat, lng, address, image, check_result, image_candidate) values
  ('t-event', 'event', 'Music', 'Test concert night', repeat('A real description. ', 3), 'live', '00000000-0000-0000-0000-000000000003', 'Test Op', '250780000003', '123456',
   now() + interval '10 days', 1000, 1000, null, null, null, false, -1.95, 30.06, 'Kigali', 'https://example.org/a.jpg', '{"pass": true, "fixes": [], "flags": []}', null),
  ('t-place', 'place', 'Museums', 'Test museum visit', repeat('A real description. ', 3), 'live', '00000000-0000-0000-0000-000000000003', 'Test Op', '250780000003', '123456',
   null, null, null, 'Daily 8:00 to 17:00', '$', null, false, -1.95, 30.06, 'Kigali', 'https://example.org/b.jpg', null, null),
  ('t-item', 'item', 'Coffee', 'Test coffee bag', repeat('A real description. ', 3), 'live', '00000000-0000-0000-0000-000000000003', 'Test Op', '250780000003', '123456',
   null, null, 5000, null, null, 1000, true, null, null, null, 'https://example.org/c.jpg', null, null),
  ('t-ended', 'event', 'Music', 'Test old concert', repeat('A real description. ', 3), 'live', '00000000-0000-0000-0000-000000000003', 'Test Op', null, null,
   now() - interval '2 days', 100, 0, null, null, null, false, -1.95, 30.06, 'Kigali', 'https://example.org/d.jpg', null, null),
  ('t-small', 'event', 'Music', 'Test tiny concert', repeat('A real description. ', 3), 'live', '00000000-0000-0000-0000-000000000003', 'Test Op', null, null,
   now() + interval '3 days', 3, 0, null, null, null, false, -1.95, 30.06, 'Kigali', 'https://example.org/e.jpg', null, null),
  ('t-admin', 'event', 'Music', 'Test admin listing', repeat('A real description. ', 3), 'live', null, null, null, null,
   now() + interval '5 days', null, 0, null, null, null, false, -1.95, 30.06, 'Kigali', 'https://example.org/f.jpg',
   '{"pass": true, "fixes": [], "flags": ["internal note"]}', '{"url": "https://example.org/cand.jpg", "owner": "Someone"}'),
  ('t-pending', 'event', 'Music', 'Test pending concert', repeat('A real description. ', 3), 'pending_review', '00000000-0000-0000-0000-000000000003', 'Test Op', null, null,
   now() + interval '5 days', null, 0, null, null, null, false, -1.95, 30.06, 'Kigali', 'https://example.org/g.jpg',
   '{"pass": true, "fixes": [], "flags": ["The AI wanted a second look."]}', null);

-- An operator's uploaded photo, and the 300 old files of operator 3.
insert into storage.objects (bucket_id, name, owner) values
  ('listing-photos', '00000000-0000-0000-0000-000000000003/t-event-1.jpg', '00000000-0000-0000-0000-000000000003'),
  ('listing-photos', '00000000-0000-0000-0000-000000000001/u-1.jpg', '00000000-0000-0000-0000-000000000001');
insert into storage.objects (bucket_id, name, owner, created_at)
  select 'listing-photos', '00000000-0000-0000-0000-000000000005/old-' || g || '.jpg', '00000000-0000-0000-0000-000000000005', now() - interval '2 days'
  from generate_series(1, 300) g;

\set B 'https://gdckwjngtdbfavdfxwxr.supabase.co/storage/v1/object/public/listing-photos/'

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Bookings: per-user caps
-- ═════════════════════════════════════════════════════════════════════════════
select tests.act('00000000-0000-0000-0000-000000000001');
select tests.ok('1a user books 20 tickets in one booking (the app''s maximum)',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-event', '00000000-0000-0000-0000-000000000001', 'U', 20, 'event')$q$);
select tests.err('1b more than 20 active on one listing is refused',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-event', '00000000-0000-0000-0000-000000000001', 'U', 1, 'event')$q$,
  'up to 20');
-- Five visits on the same place, sixth refused.
select tests.ok('1c five bookings on one listing',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type, day)
     select 't-place', '00000000-0000-0000-0000-000000000001', 'U', 1, 'place', (now() at time zone 'Africa/Kigali')::date + 1 from generate_series(1, 5)$q$);
select tests.err('1d a sixth active booking on one listing is refused',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type, day) values ('t-place', '00000000-0000-0000-0000-000000000001', 'U', 1, 'place', (now() at time zone 'Africa/Kigali')::date + 1)$q$,
  'already have 5');
select tests.ok('1e cancelling one of them',
  $q$update public.bookings set cancelled_at = now() where id = (select id from public.bookings where listing_id = 't-place' and cancelled_at is null limit 1)$q$);
select tests.ok('1f after cancelling, booking again works',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type, day) values ('t-place', '00000000-0000-0000-0000-000000000001', 'U', 1, 'place', (now() at time zone 'Africa/Kigali')::date + 1)$q$);
-- Existing rules still apply.
select tests.err('1g ended event still refused',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-ended', '00000000-0000-0000-0000-000000000001', 'U', 1, 'event')$q$,
  'has ended');
select tests.err('1h capacity still enforced',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-small', '00000000-0000-0000-0000-000000000001', 'U', 4, 'event')$q$,
  'Only 3 left');
select tests.err('1i item still needs delivery or pickup',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-item', '00000000-0000-0000-0000-000000000001', 'U', 1, 'item')$q$,
  'delivery or pickup');
select tests.eq('1j user_id is still forced to the caller',
  $q$with b as (insert into public.bookings (listing_id, user_id, name, qty, type, fulfilment) values ('t-item', '00000000-0000-0000-0000-000000000002', 'U', 1, 'item', 'pickup') returning user_id) select user_id::text from b$q$,
  '00000000-0000-0000-0000-000000000001');

-- Past visits don't count as active.
reset role; reset request.jwt.claims;
update public.bookings set day = (now() at time zone 'Africa/Kigali')::date - 3 where listing_id = 't-place' and user_id = '00000000-0000-0000-0000-000000000001';
select tests.act('00000000-0000-0000-0000-000000000001');
select tests.ok('1k past visits don''t count towards the per-listing limit',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type, day) values ('t-place', '00000000-0000-0000-0000-000000000001', 'U', 1, 'place', (now() at time zone 'Africa/Kigali')::date + 2)$q$);

-- Hourly limit: user 2 makes 10 bookings across listings, the 11th is refused.
select tests.act('00000000-0000-0000-0000-000000000002');
select tests.ok('1l ten bookings in an hour across listings',
  $q$do $d$ begin
       for i in 1..5 loop insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-event', '00000000-0000-0000-0000-000000000002', 'U2', 1, 'event'); end loop;
       for i in 1..5 loop insert into public.bookings (listing_id, user_id, name, qty, type, fulfilment) values ('t-item', '00000000-0000-0000-0000-000000000002', 'U2', 1, 'item', 'pickup'); end loop;
     end $d$$q$);
select tests.err('1m the 11th booking in an hour is refused',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type, day) values ('t-place', '00000000-0000-0000-0000-000000000002', 'U2', 1, 'place', (now() at time zone 'Africa/Kigali')::date + 1)$q$,
  'last hour');

-- Admins aren't capped; suspended accounts still can't book.
select tests.act('00000000-0000-0000-0000-00000000000a');
select tests.ok('1n admin can book 30 at once on a listing',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-event', '00000000-0000-0000-0000-00000000000a', 'A', 30, 'event')$q$);
select tests.act('00000000-0000-0000-0000-000000000006');
select tests.err('1o suspended account still can''t book',
  $q$insert into public.bookings (listing_id, user_id, name, qty, type) values ('t-event', '00000000-0000-0000-0000-000000000006', 'S', 1, 'event')$q$,
  'suspended');
-- The operator still sees bookings on their own listings.
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.eq('1p operator reads bookings on own listings (no permission errors)',
  $q$select (count(*) > 0)::text from public.bookings b join public.listings l on l.id = b.listing_id where l.operator_id = '00000000-0000-0000-0000-000000000003'$q$, 'true');

-- ═════════════════════════════════════════════════════════════════════════════
-- 2 + 4. Storage: who can upload, no replace, no operator delete
-- ═════════════════════════════════════════════════════════════════════════════
select tests.act('00000000-0000-0000-0000-000000000001');
select tests.err('2a a signed-in non-operator can''t upload',
  $q$insert into storage.objects (bucket_id, name, owner) values ('listing-photos', '00000000-0000-0000-0000-000000000001/x.jpg', '00000000-0000-0000-0000-000000000001')$q$,
  'row-level security');
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.ok('2b an operator uploads into their own folder',
  $q$insert into storage.objects (bucket_id, name, owner) values ('listing-photos', '00000000-0000-0000-0000-000000000003/t-new-1.jpg', '00000000-0000-0000-0000-000000000003')$q$);
select tests.err('2c an operator can''t upload into someone else''s folder',
  $q$insert into storage.objects (bucket_id, name, owner) values ('listing-photos', '00000000-0000-0000-0000-000000000001/y.jpg', '00000000-0000-0000-0000-000000000003')$q$,
  'row-level security');
select tests.act('00000000-0000-0000-0000-000000000006');
select tests.err('2d a suspended operator can''t upload',
  $q$insert into storage.objects (bucket_id, name, owner) values ('listing-photos', '00000000-0000-0000-0000-000000000006/z.jpg', '00000000-0000-0000-0000-000000000006')$q$,
  'row-level security');
select tests.act('00000000-0000-0000-0000-00000000000a');
select tests.ok('2e an admin (not an operator) uploads into their own folder',
  $q$insert into storage.objects (bucket_id, name, owner) values ('listing-photos', '00000000-0000-0000-0000-00000000000a/a.jpg', '00000000-0000-0000-0000-00000000000a')$q$);
select tests.act('00000000-0000-0000-0000-000000000004');
select tests.ok('2f an operator uploads 30 files in an hour',
  $q$insert into storage.objects (bucket_id, name, owner) select 'listing-photos', '00000000-0000-0000-0000-000000000004/r-' || g || '.jpg', '00000000-0000-0000-0000-000000000004' from generate_series(1, 30) g$q$);
select tests.err('2g the 31st upload in an hour is refused',
  $q$insert into storage.objects (bucket_id, name, owner) values ('listing-photos', '00000000-0000-0000-0000-000000000004/r-31.jpg', '00000000-0000-0000-0000-000000000004')$q$,
  'row-level security');
select tests.act('00000000-0000-0000-0000-000000000005');
select tests.err('2h an operator with 300 files can''t upload more',
  $q$insert into storage.objects (bucket_id, name, owner) values ('listing-photos', '00000000-0000-0000-0000-000000000005/new.jpg', '00000000-0000-0000-0000-000000000005')$q$,
  'row-level security');
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.eq('4a the operator can''t overwrite (update) their file',
  $q$with u as (update storage.objects set metadata = '{"swapped": true}' where name = '00000000-0000-0000-0000-000000000003/t-event-1.jpg' returning 1) select count(*)::text from u$q$, '0');
select tests.eq('4b the operator can''t delete their file (no delete-and-reupload swap)',
  $q$with d as (delete from storage.objects where name = '00000000-0000-0000-0000-000000000003/t-event-1.jpg' returning 1) select count(*)::text from d$q$, '0');
select tests.eq('4c the operator still reads their own files',
  $q$select (count(*) >= 2)::text from storage.objects where name like '00000000-0000-0000-0000-000000000003/%'$q$, 'true');
select tests.act('00000000-0000-0000-0000-00000000000a');
select tests.eq('4d an admin can delete a file',
  $q$with d as (delete from storage.objects where name = '00000000-0000-0000-0000-00000000000a/a.jpg' returning 1) select count(*)::text from d$q$, '1');
reset role; reset request.jwt.claims;
select tests.eq('4e the storage "replace own" update policy is gone',
  $q$select count(*)::text from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'UPDATE'$q$, '0');

-- ═════════════════════════════════════════════════════════════════════════════
-- 4 + 6. Listing guard: photo paths, image_candidate, check_result
-- ═════════════════════════════════════════════════════════════════════════════
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.err('4f operator can''t use a photo from another site',
  $q$insert into public.listings (id, type, title, status, image) values ('t-op-ext', 'event', 'Operator draft', 'draft', 'https://evil.example/x.jpg')$q$,
  'Upload the photo');
select tests.err('4g operator can''t use someone else''s uploaded photo',
  format($q$insert into public.listings (id, type, title, status, image) values ('t-op-other', 'event', 'Operator draft', 'draft', %L)$q$, :'B' || '00000000-0000-0000-0000-000000000001/u-1.jpg'),
  'Upload the photo');
select tests.err('4h operator can''t point at a file that was never uploaded',
  format($q$insert into public.listings (id, type, title, status, image) values ('t-op-missing', 'event', 'Operator draft', 'draft', %L)$q$, :'B' || '00000000-0000-0000-0000-000000000003/nope.jpg'),
  'Upload the photo');
select tests.err('4i operator can''t use another project''s copy of the same path',
  format($q$insert into public.listings (id, type, title, status, image) values ('t-op-proj', 'event', 'Operator draft', 'draft', %L)$q$, 'https://otherproject1234567.supabase.co/storage/v1/object/public/listing-photos/00000000-0000-0000-0000-000000000003/t-event-1.jpg'),
  'Upload the photo');
select tests.err('4j image_small is checked too',
  format($q$insert into public.listings (id, type, title, status, image, image_small) values ('t-op-small', 'event', 'Operator draft', 'draft', %L, 'https://evil.example/s.jpg')$q$, :'B' || '00000000-0000-0000-0000-000000000003/t-event-1.jpg'),
  'Upload the photo');
select tests.ok('4k operator saves a draft with their own uploaded photo',
  format($q$insert into public.listings (id, type, title, status, image) values ('t-op-good', 'event', 'Operator draft', 'draft', %L)$q$, :'B' || '00000000-0000-0000-0000-000000000003/t-event-1.jpg'));
select tests.ok('4l operator edits a listing whose (admin-set) outside photo is unchanged',
  $q$update public.listings set description = description || ' More.' where id = 't-event'$q$);
select tests.ok('4m operator with no photo can still save a draft',
  $q$insert into public.listings (id, type, title, status) values ('t-op-nophoto', 'event', 'Operator draft', 'draft')$q$);
select tests.act('00000000-0000-0000-0000-00000000000a');
select tests.ok('4n admin can still use a photo from another site',
  $q$insert into public.listings (id, type, title, status, image) values ('t-adm-ext', 'event', 'Admin draft', 'draft', 'https://example.org/z.jpg')$q$);

-- check_result and image_candidate from non-admins.
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.ok('6a operator sends a fake clean check with a candidate photo',
  format($q$insert into public.listings (id, type, title, status, image, check_result, image_candidate) values ('t-op-fake', 'event', 'Operator draft', 'pending_review', %L, '{"pass": true, "fixes": [], "flags": []}', '{"url": "https://example.org/x.jpg", "owner": "x"}')$q$, :'B' || '00000000-0000-0000-0000-000000000003/t-event-1.jpg'));
reset role; reset request.jwt.claims;
select tests.eq('6b ...stored as waiting for the automatic check',
  $q$select check_result::text from public.listings where id = 't-op-fake'$q$, '{"pass": true, "fixes": [], "flags": ["Waiting for the automatic check."]}');
select tests.eq('6c ...and without the candidate photo',
  $q$select coalesce(image_candidate::text, 'null') from public.listings where id = 't-op-fake'$q$, 'null');
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.ok('6d operator records "automatic check unavailable" on a pending listing (app flow)',
  $q$update public.listings set check_result = '{"pass": true, "fixes": [], "flags": ["Automatic check unavailable"]}' where id = 't-op-fake' and status = 'pending_review'$q$);
reset role; reset request.jwt.claims;
select tests.eq('6e ...kept as sent',
  $q$select check_result->'flags'->>0 from public.listings where id = 't-op-fake'$q$, 'Automatic check unavailable');
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.ok('6f operator saves a listing that needs fixes, with the browser''s fixes',
  $q$update public.listings set status = 'needs_fixes', check_result = '{"pass": true, "fixes": ["Add a photo."], "flags": ["forged"]}' where id = 't-op-nophoto'$q$);
reset role; reset request.jwt.claims;
select tests.eq('6g ...fixes kept, pass forced false, flags dropped',
  $q$select check_result::text from public.listings where id = 't-op-nophoto'$q$, '{"pass": false, "fixes": ["Add a photo."], "flags": []}');
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.ok('6h operator re-saves a pending listing without changing it',
  $q$update public.listings set title = title where id = 't-pending'$q$);
reset role; reset request.jwt.claims;
select tests.eq('6i ...the AI''s reasons stay',
  $q$select check_result->'flags'->>0 from public.listings where id = 't-pending'$q$, 'The AI wanted a second look.');
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.ok('6j operator sets a live listing live again with no change',
  $q$update public.listings set status = 'live', check_result = '{"pass": true, "fixes": [], "flags": []}' where id = 't-event'$q$);
reset role; reset request.jwt.claims;
select tests.eq('6k ...a real edit (4l) sent it to review with the waiting note',
  $q$select status || ' ' || (check_result->'flags'->>0) from public.listings where id = 't-event'$q$, 'pending_review Waiting for the automatic check.');
update public.listings set status = 'live', check_result = '{"pass": true, "fixes": [], "flags": [], "moderation": {"by": "test"}}' where id = 't-event';
select tests.act('00000000-0000-0000-0000-000000000003');
select tests.ok('6l operator re-saves the live listing unchanged',
  $q$update public.listings set status = 'live', check_result = '{"pass": true, "fixes": [], "flags": []}' where id = 't-event'$q$);
reset role; reset request.jwt.claims;
select tests.eq('6m ...stays live and keeps the server''s check result',
  $q$select status || ' ' || (check_result->'moderation'->>'by') from public.listings where id = 't-event'$q$, 'live test');
select tests.act('00000000-0000-0000-0000-00000000000a');
select tests.ok('6n admin still sets check_result and image_candidate',
  $q$update public.listings set check_result = '{"pass": false, "fixes": ["Rejected in review."]}', image_candidate = '{"url": "https://example.org/k.jpg", "owner": "K"}' where id = 't-adm-ext'$q$);
reset role; reset request.jwt.claims;
select tests.eq('6o ...as sent',
  $q$select (check_result->'fixes'->>0) || ' ' || (image_candidate->>'url') from public.listings where id = 't-adm-ext'$q$, 'Rejected in review. https://example.org/k.jpg');

-- URL constraints (admins included).
select tests.act('00000000-0000-0000-0000-00000000000a');
select tests.err('6p source_url must be https',
  $q$update public.listings set source_url = 'javascript:alert(1)' where id = 't-adm-ext'$q$, 'listings_source_url_https');
select tests.err('6q photo credit links must be https',
  $q$update public.listings set photo_credit = '{"author": "x", "license": "CC", "licenseUrl": "http://creativecommons.org/", "sourceUrl": "https://example.org"}' where id = 't-adm-ext'$q$, 'listings_photo_credit_https');
select tests.err('6r image_candidate url must be https',
  $q$update public.listings set image_candidate = '{"url": "data:text/html,hi", "owner": "x"}' where id = 't-adm-ext'$q$, 'listings_image_candidate_https');
select tests.ok('6s https links are fine',
  $q$update public.listings set source_url = 'https://example.org/p', photo_credit = '{"author": "x", "license": "CC BY", "licenseUrl": "https://creativecommons.org/licenses/by/4.0", "sourceUrl": "https://example.org"}' where id = 't-adm-ext'$q$);
reset role; reset request.jwt.claims;
select tests.eq('6t the new constraints are validated',
  $q$select string_agg(conname || '=' || convalidated, ',' order by conname) from pg_constraint where conrelid = 'public.listings'::regclass and conname like '%https'$q$,
  'listings_image_candidate_https=true,listings_photo_credit_https=true,listings_source_url_https=true');
select tests.eq('6u no http creativecommons links left',
  $q$select count(*)::text from public.listings where photo_credit->>'licenseUrl' like 'http://%'$q$, '0');

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Column access to listings
-- ═════════════════════════════════════════════════════════════════════════════
select tests.act(null);
select tests.err('5a anon: select * is refused', $q$select * from public.listings$q$, 'permission denied');
select tests.ok('5b anon: the signed-out card columns work',
  $q$select id, type, category, title, description, image, image_small, photo_credit, lat, lng, address, starts_at, ends_at, price, hours, price_range, source, source_name, source_url, operator_name, status, created_at from public.listings$q$);
select tests.eq('5c anon: still only live listings', $q$select bool_and(status = 'live')::text from public.listings$q$, 'true');
select tests.err('5d anon: no WhatsApp number', $q$select operator_whatsapp from public.listings$q$, 'permission denied');
select tests.err('5e anon: no MoMo code', $q$select operator_merchant_code from public.listings$q$, 'permission denied');
select tests.err('5f anon: no owner id', $q$select operator_id from public.listings$q$, 'permission denied');
select tests.err('5g anon: no check_result', $q$select check_result from public.listings$q$, 'permission denied');
select tests.ok('5h anon: count(*) works (PostgREST count)', $q$select count(*) from public.listings$q$);
select tests.err('5i anon: listing_internals is refused',
  $q$select count(*) from public.listing_internals(null)$q$, 'permission denied');

select tests.act('00000000-0000-0000-0000-000000000001');
select tests.ok('5j user: detail columns incl. operator contact work',
  $q$select id, capacity, stock, delivery, pickup, booking_url, booking_note, operator_id, operator_whatsapp, operator_merchant_code, updated_at from public.listings$q$);
select tests.err('5k user: no check_result', $q$select check_result from public.listings$q$, 'permission denied');
select tests.err('5l user: no image_candidate', $q$select image_candidate from public.listings$q$, 'permission denied');
select tests.err('5m user: no status_before_removal', $q$select status_before_removal from public.listings$q$, 'permission denied');
select tests.eq('5n user: listing_internals gives nothing',
  $q$select count(*)::text from public.listing_internals(null)$q$, '0');

select tests.act('00000000-0000-0000-0000-000000000003');
select tests.eq('5o owner: listing_internals gives own check results only, no candidate',
  $q$select string_agg(id || ':' || (check_result is not null) || ':' || (image_candidate is null), ',' order by id) from public.listing_internals(null) where id in ('t-pending', 't-admin')$q$,
  't-pending:true:true');
select tests.eq('5p owner: listing_internals for one id',
  $q$select check_result->'flags'->>0 from public.listing_internals('t-pending')$q$, 'The AI wanted a second look.');
-- The app writes listings with a plain update (or insert when new), not an
-- upsert: "on conflict do update set check_result = excluded.check_result"
-- needs SELECT on check_result, which only the service role has now.
select tests.ok('5q owner: edit with update ... returning, check_result included (app edit path)',
  format($q$update public.listings set title = 'Operator draft 2', description = 'x', status = 'draft', image = %L, check_result = '{"pass": false, "fixes": ["x"]}'
            where id = 't-op-good' returning id, title, status, operator_id, updated_at$q$, :'B' || '00000000-0000-0000-0000-000000000003/t-event-1.jpg'));
select tests.ok('5q2 owner: new listing with insert ... returning, check_result included (app new path)',
  $q$insert into public.listings (id, type, title, status, check_result) values ('t-op-new', 'event', 'Operator draft', 'draft', '{"pass": false, "fixes": ["Add a photo."]}') returning id, status$q$);
select tests.err('5q3 owner: an upsert that sets check_result from excluded is refused (why the app doesn''t upsert)',
  $q$insert into public.listings (id, type, title, status, check_result) values ('t-op-new', 'event', 'Operator draft', 'draft', '{}') on conflict (id) do update set check_result = excluded.check_result$q$,
  'permission denied');
select tests.ok('5q4 owner: an upsert without internal columns still works',
  $q$insert into public.listings (id, type, title, status) values ('t-op-new', 'event', 'Operator draft 5', 'draft') on conflict (id) do update set title = excluded.title, status = excluded.status returning id$q$);
select tests.ok('5r owner: update own listing with returning', $q$update public.listings set title = 'Operator draft 3' where id = 't-op-good' returning id$q$);
select tests.ok('5s owner: delete own draft', $q$delete from public.listings where id = 't-op-good' returning id$q$);

select tests.act('00000000-0000-0000-0000-00000000000a');
select tests.ok('5z3 admin: insert and update with internal columns (app admin paths)',
  $q$insert into public.listings (id, type, title, status, check_result, image_candidate) values ('t-adm-new', 'event', 'Admin import', 'pending_review', '{"pass": true, "fixes": [], "flags": []}', '{"url": "https://example.org/n.jpg", "owner": "N"}') returning id$q$);
select tests.ok('5z4 admin: update with internal columns',
  $q$update public.listings set check_result = '{"pass": true, "fixes": []}', image_candidate = null where id = 't-adm-new' returning id$q$);
select tests.eq('5t admin: listing_internals includes candidate and removal status',
  $q$select (image_candidate->>'url') || ' ' || (check_result->'flags'->>0) from public.listing_internals('t-admin')$q$,
  'https://example.org/cand.jpg internal note');
select tests.ok('5u admin: take down and restore still work',
  $q$update public.listings set status = 'removed' where id = 't-admin' returning id$q$);
select tests.eq('5v admin: status_before_removal via listing_internals',
  $q$select status_before_removal from public.listing_internals('t-admin')$q$, 'live');

select tests.act('service');
select tests.ok('5w service role (scraper, functions): select * still works', $q$select * from public.listings$q$);

-- Shared trips: signed out, no operator contact details.
reset role; reset request.jwt.claims;
insert into public.trips (id, user_id, title, share_token) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000001', 'Trip', '00000000-0000-0000-0000-0000000000f2');
insert into public.trip_items (trip_id, listing_id) values ('00000000-0000-0000-0000-0000000000f1', 't-item');
select tests.act(null);
select tests.eq('5x shared trip signed out: no WhatsApp or MoMo code',
  $q$select ((get_shared_trip('00000000-0000-0000-0000-0000000000f2')->'items'->0->'listing') ?| array['operator_whatsapp', 'operator_merchant_code'])::text$q$, 'false');
select tests.act('00000000-0000-0000-0000-000000000002');
select tests.eq('5y shared trip signed in: contact details still there',
  $q$select (get_shared_trip('00000000-0000-0000-0000-0000000000f2')->'items'->0->'listing'->>'operator_whatsapp')$q$, '250780000003');

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Tracking: global hourly cap and retention
-- ═════════════════════════════════════════════════════════════════════════════
reset role; reset request.jwt.claims;
select tests.act(null);
select tests.ok('3a anon tracks a view', $q$select public.track_listing_event('t-item', 'view', 'session-aaaaaaaaaaaa-1', null, 'phone')$q$);
reset role; reset request.jwt.claims;
select tests.eq('3b ...recorded', $q$select count(*)::text from public.listing_events$q$, '1');
-- Fill the last hour up to the global cap, spread over listings that are under their own cap.
insert into public.listing_events (listing_id, kind, session_id, device, created_at)
  select 't-place', 'view', 'bulk-session-' || lpad((g % 5000)::text, 6, '0'), 'phone', now() - interval '30 minutes'
  from generate_series(1, 9999) g;
select tests.act(null);
select tests.ok('3c anon tracks on another listing at the global cap', $q$select public.track_listing_event('t-event', 'view', 'session-bbbbbbbbbbbb-2', null, 'phone')$q$);
reset role; reset request.jwt.claims;
select tests.eq('3d ...dropped (10000 events in the last hour)', $q$select count(*)::text from public.listing_events where listing_id = 't-event'$q$, '0');
delete from public.listing_events where session_id like 'bulk-session-%';
insert into public.listing_events (listing_id, kind, session_id, device, created_at) values
  ('t-item', 'view', 'old-session-0000000001', 'phone', now() - interval '401 days'),
  ('t-item', 'view', 'new-session-0000000001', 'phone', now() - interval '399 days');
select tests.ok('3e retention clean-up runs', $q$select private.prune_listing_events()$q$);
select tests.eq('3f ...deletes events older than 400 days only',
  $q$select string_agg(session_id, ',' order by session_id) from public.listing_events where session_id like '%-session-0000000001'$q$, 'new-session-0000000001');
select tests.act(null);
select tests.err('3g the clean-up can''t be called through the API', $q$select private.prune_listing_events()$q$, 'permission denied');
select tests.err('3h signed out: the photo helpers can''t be called', $q$select private.is_own_photo('x', null)$q$, 'permission denied');
select tests.err('3i signed out: the upload check can''t be called', $q$select private.can_upload_photo()$q$, 'permission denied');
select tests.eq('3j nobody but postgres reads private.settings',
  $q$select (has_table_privilege('anon', 'private.settings', 'select') or has_table_privilege('authenticated', 'private.settings', 'select'))::text$q$, 'false');
reset role; reset request.jwt.claims;

-- Last, because renaming the business sends the operator's live listings back
-- to review (listings_moderation_gate, unchanged since 0007).
select tests.ok('5z operator renames their business: their listings follow (operators_sync_listings)',
  $q$update public.operators set business = 'Test Op Renamed' where user_id = '00000000-0000-0000-0000-000000000003'$q$);
reset role; reset request.jwt.claims;
select tests.eq('5z2 ...listing shows the new name', $q$select operator_name from public.listings where id = 't-item'$q$, 'Test Op Renamed');


-- ═════════════════════════════════════════════════════════════════════════════
-- Running the migration again changes nothing and doesn't fail (checked by the runner).
-- ═════════════════════════════════════════════════════════════════════════════
