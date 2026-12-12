-- Epiphany: official booking and ticket links on listings.
--
-- Run after 0007_moderation.sql. Safe to run more than once.
--
-- Many real places need booking ahead (gorilla permits for Volcanoes
-- National Park, Akagera, the Nyungwe canopy walk) and many events sell
-- tickets or take registrations on their own site. These two optional
-- columns let a listing point to that official page:
--
--   * listings.booking_url: the official page to book, buy tickets or
--     register. https:// only, at most 500 characters.
--   * listings.booking_note: a short line such as "Permits must be booked in
--     advance" or "Free entry, no booking needed". At most 200 characters.
--
-- The app shows the link as "Book on the official site" (events: "Get
-- tickets" / "Register"), opening in a new tab, with the note under it.
--
-- No data here: verified links are collected separately
-- (content/booking-links.json) and loaded by a later data migration.
--
-- Access, unchanged from earlier migrations:
--   * 0001 grants select on public.listings to anon and select, insert,
--     update, delete to authenticated at table level, so the new columns are
--     covered without new grants (table-level privileges include columns
--     added later). Row-level security still decides which rows: anyone
--     reads live listings; operators insert and update their own; admins
--     everything.
--   * Operators may set both columns on their own listings.
--     private.listings_guard (0001) leaves them alone (it only overwrites
--     the operator and source columns).
--   * private.listings_moderation_gate (0007) compares the whole row, so an
--     operator who changes the link or note on a live listing sends it back
--     through the automatic check like any other edit.

alter table public.listings add column if not exists booking_url text;
alter table public.listings add column if not exists booking_note text;

do $$ begin
  alter table public.listings add constraint listings_booking_url_valid
    check (booking_url is null or (booking_url ~ '^https://[^\s/?#]+\.[^\s]*$' and char_length(booking_url) <= 500));
exception when duplicate_object then null;
end $$;

do $$ begin
  alter table public.listings add constraint listings_booking_note_length
    check (booking_note is null or char_length(booking_note) <= 200);
exception when duplicate_object then null;
end $$;

comment on column public.listings.booking_url is
  'Official page to book, buy tickets or register (https only, max 500). Shown as "Book on the official site".';
comment on column public.listings.booking_note is
  'Short booking guidance, e.g. "Permits must be booked in advance" (max 200).';
