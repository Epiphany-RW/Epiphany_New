-- Scraper sources, 26 Dec 2026 (approved by Tobi). Run once in the Supabase SQL editor; safe to run again.
-- The worker reads public.scrape_sources (scraper/src/control.js loadConfig). The feed reader and feed URL
-- for rcb-events come from scraper/sources.json by the same id, so deploy the scraper code before or with this.
-- Needs 0006_scraper_control.sql.

-- 1. Rwanda Convention Bureau calendar: the row exists (switched off, kind 'mixed'); switch it on as an event source.
insert into public.scrape_sources (id, name, url, kind, enabled, images_allowed, follow_links, notes)
values ('rcb-events', 'Rwanda Convention Bureau', 'https://rcb.rw/events', 'event', true, true, 0, 'Data behind RCB''s public calendar (https://rcb.rw/events), read from https://rcb.rw/api/cms/events once per run; not published as an official feed. Credited to Rwanda Convention Bureau and linked (the event''s own https page when RCB gives one, otherwise the calendar). Approved by Tobi 26 Dec 2026. No robots.txt (404) on 26 Dec 2026. Month-only dates (the 1st as a placeholder) are held for review; events we already list from the organiser''s own site are dropped as duplicates. Images: The feed has no images, so every listing goes to Needs a photo. No images are invented.')
on conflict (id) do update set
  name = excluded.name, url = excluded.url, kind = excluded.kind, enabled = excluded.enabled,
  images_allowed = excluded.images_allowed, follow_links = excluded.follow_links, notes = excluded.notes;

-- 2. Resale marketplaces recorded as competitors, switched off (like ticqet). An existing row is left as it is.
insert into public.scrape_sources (id, name, url, kind, enabled, images_allowed, follow_links, notes)
values
  ('rwandamart', 'RwandaMart', 'https://rwandamart.rw/', 'mixed', false, false, 0, 'Marketplace reselling other makers; treated as a competitor (Tobi, 26 Dec 2026). Do not scrape. Images: Competitor: none of its content or images are used.'),
  ('tuma250', 'Tuma 250', 'https://tuma250.com/', 'mixed', false, false, 0, 'Marketplace reselling other makers; treated as a competitor (Tobi, 26 Dec 2026). Do not scrape. Images: Competitor: none of its content or images are used.'),
  ('murukali', 'Murukali', 'https://murukali.com/', 'mixed', false, false, 0, 'Marketplace reselling other makers; treated as a competitor (Tobi, 26 Dec 2026). Do not scrape. Images: Competitor: none of its content or images are used.')
on conflict (id) do nothing;

-- Check:
-- select id, kind, enabled, left(notes, 80) from public.scrape_sources where id in ('rcb-events', 'rwandamart', 'tuma250', 'murukali');
