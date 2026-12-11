-- Epiphany: review queue for imported (scraped) listings.
--
-- Run after 0003_more_places.sql. Safe to run more than once.
--
-- 1. listings.image_candidate: for listings found on the web, a photo the
--    source used, kept as a link for admins only. It belongs to the outlet or
--    organiser, so it is never shown publicly. Once permission is given, put
--    the photo in Storage and set listings.image instead.
-- 2. Four confirmed events (organiser page or two independent reports, from
--    content/events-to-verify.json, checked 2026-12-10) seeded as
--    'pending_review'. Row-level security only shows 'live' listings to the
--    public, so they stay hidden until an admin approves them in the app
--    (Admin > Waiting for review). Prices are not published yet (null, shown
--    as "Price TBA"). Events without an announced start time are stored at
--    00:00 Kigali time, which the app shows as "Time TBA".

alter table public.listings
  add column if not exists image_candidate jsonb
  check (image_candidate is null or jsonb_typeof(image_candidate) = 'object');

insert into public.listings
  (id, type, category, title, description, image, image_small, image_candidate, lat, lng, address, starts_at, price, source, source_name, source_url, status, check_result)
values
  ('e-pfl-africa-finals-2026', 'event', 'Sports', 'PFL Africa 2026 Finals', 'The Professional Fighters League''s African season ends in Kigali: 13 fights, with Angola''s Shido Boris Esperança against Nigeria''s David Samuel in the welterweight final. Each champion takes US$100,000. Prelims from 3 PM, main card from 6 PM (times from a fan site; confirm with PFL).', null, null, '{"url":"https://www.newtimes.co.rw/thenewtimes/uploads/images/2026/10/12/116515.jpeg","owner":"The New Times (Rwanda); photo likely supplied by PFL. Copyrighted, do not reuse without permission."}'::jsonb, -1.9531, 30.1156, 'BK Arena, Remera, Kigali', '2026-12-12T18:00:00+02:00', null, 'scraped', 'Professional Fighters League (PFL Africa)', 'https://www.newtimes.co.rw/article/39631/sports/kigali-to-host-2026-pfl-africa-finals-in-december', 'pending_review', '{"pass":false,"fixes":[]}'::jsonb),
  ('e-kivumbi-king-cyacyana', 'event', 'Music', 'Kivumbi King: The Evolution of Cyacyana', 'Rwandan rapper and singer Kivumbi King''s first headline arena show, with Uganda''s Joshua Baraka on the bill. Organised by Intore Entertainment.', null, null, '{"url":"https://www.newtimes.co.rw/thenewtimes/uploads/images/2026/10/28/117690.jpg","owner":"The New Times, credited ''Courtesy'' (photo of Kivumbi King). Copyrighted."}'::jsonb, -1.9531, 30.1156, 'BK Arena, Remera, Kigali', '2026-12-27T00:00:00+02:00', null, 'scraped', 'Intore Entertainment', 'https://www.newtimes.co.rw/article/40031/entertainment/music/kivumbi-king-brings-the-evolution-of-cyacyana-to-bk-arena', 'pending_review', '{"pass":false,"fixes":[]}'::jsonb),
  ('e-ahaic-2027', 'event', 'Business & tech', 'Africa Health Agenda International Conference (AHAIC 2027)', 'Africa''s big health policy conference, convened by Amref Health Africa, Rwanda''s Ministry of Health, WHO AFRO and Africa CDC. Youth Conference and Walk for Change on 28 Feb; main conference 1 to 3 March. Hybrid, with some sessions streamed.', null, null, '{"url":"https://ahaic.org/wp-content/uploads/2025/04/54367301410_0b20bf970c_k.jpg","owner":"AHAIC / Amref Health Africa (file name suggests Flickr). Copyrighted."}'::jsonb, -1.9553, 30.0938, 'Kigali Convention Centre, Kimihurura, Kigali', '2027-02-28T00:00:00+02:00', null, 'scraped', 'Amref Health Africa with MoH Rwanda, WHO AFRO and Africa CDC', 'https://ahaic.org/', 'pending_review', '{"pass":false,"fixes":[]}'::jsonb),
  ('e-eapce-2027', 'event', 'Business & tech', '12th East African Petroleum Conference and Exhibition (EAPCE''27)', 'The East African Community''s flagship oil and gas conference, held every two years and hosted by Rwanda in 2027. Organisers expect more than 1,500 delegates. Field trips run 5 to 7 and 12 to 14 March. Runs 9 to 11 March 2027.', null, null, '{"url":"https://www.newtimes.co.rw/thenewtimes/uploads/images/2026/08/06/112028.jpg","owner":"The New Times. Copyrighted."}'::jsonb, -1.9553, 30.0938, 'Kigali Convention Centre, Kimihurura, Kigali', '2027-03-09T00:00:00+02:00', null, 'scraped', 'East African Community with the Government of Rwanda', 'https://eapce.eac.int/index.php/about-eapce27/about-the-eapce27', 'pending_review', '{"pass":false,"fixes":[]}'::jsonb)
on conflict (id) do nothing;
