-- 0010: official booking / tickets links and notes for the seeded listings.
-- Source: content/booking-links.json (checked 2026-12-11; every link returned 200).
-- Left out on purpose (unsourced or unverified): p-kivu, p-kimironko, p-kcc, p-nyamirambo, p-mount-kigali, p-muhazi, p-twin-lakes, p-car-free-zone, p-nyandungu, e-kivumbi-king-cyacyana.
-- Needs 0008_booking_links.sql first.

update public.listings set booking_url = 'https://kgm.rw/visit/book-now/', booking_note = 'Free entry. Book guided tours at least a week ahead; booking is required for groups over 15.' where id = 'p-kgm';
update public.listings set booking_url = 'https://visitrwandabookings.rdb.rw/rdbportal/web/rdb/tourist-permit', booking_note = 'Gorilla permits (US$1,500 for foreign visitors) are sold on RDB''s portal, first come first served. Book early.' where id = 'p-vnp';
update public.listings set booking_url = 'https://inemaartcenter.com/visit/', booking_note = 'Free entry with no ticket needed. Groups of 10 or more should book ahead using the form on this page.' where id = 'p-inema';
update public.listings set booking_url = 'https://visitnyungwe.org/book-now/', booking_note = 'Book activities like chimp tracking and the canopy walk on the park''s own booking page before you go.' where id = 'p-nyungwe';
update public.listings set booking_url = 'https://visitakagera.org/book-now', booking_note = 'You can pay entry on arrival. Book game drives and boat trips ahead with the park.' where id = 'p-akagera';
update public.listings set booking_url = 'https://fharwanda.org/?How-to-visit-Gishwati-Mukura-National-Park', booking_note = 'Book in advance by email with Forest of Hope Association. A stay at its guesthouse or campsite is required.' where id = 'p-gishwati';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Free. Apply on IremboGov (''Visiting Genocide Memorial Sites'') at least 2 days before your visit.' where id = 'p-nyamata';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Free. Apply on IremboGov (''Visiting Genocide Memorial Sites'') at least 2 days before your visit.' where id = 'p-murambi';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Free. Apply on IremboGov (''Visiting Genocide Memorial Sites'') at least 2 days before your visit.' where id = 'p-ntarama';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Entry is paid through IremboGov. Use ''Schedule Visit'' under Rwanda Museum to book and pay online.' where id = 'p-cag';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Entry is paid through IremboGov. Use ''Schedule Visit'' under Rwanda Museum to book and pay online.' where id = 'p-kings-palace';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Entry is paid through IremboGov. Use ''Schedule Visit'' under Rwanda Museum to book and pay online.' where id = 'p-ethnographic';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Entry is paid through IremboGov. Use ''Schedule Visit'' under Rwanda Museum to book and pay online.' where id = 'p-kandt';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Entry is paid through IremboGov. Use ''Schedule Visit'' under Rwanda Museum to book and pay online.' where id = 'p-art-museum';
update public.listings set booking_url = 'https://irembo.gov.rw/home/citizen/all_services', booking_note = 'Free. Apply on IremboGov (''Visiting Genocide Memorial Sites'') at least 2 days before your visit.' where id = 'p-bisesero';
update public.listings set booking_url = 'https://ticqet.rw/#/event/Vck3exOXsBYBOWqBmaUP', booking_note = 'Buy tickets on Ticqet through PFL''s official link. Fight night is Saturday 12 December at BK Arena.' where id = 'e-pfl-africa-finals-2026';
update public.listings set booking_url = 'https://ahaic.org/register-ahaic-2027/', booking_note = 'Register online as a delegate. The early-bird rate ends 31 December 2026.' where id = 'e-ahaic-2027';
update public.listings set booking_url = 'https://qtems.qtsoftwareltd.com/p/EMS-EVT-ORG-qt-global-software-ltd-the-12th-east-african-petroleu-other-8185c4e5c2c447629c0d80cc98c699fa-70248', booking_note = 'Register online. Passes cost US$1,000 (international), US$500 (East African) and US$100 (students).' where id = 'e-eapce-2027';

-- The EAPCE page we linked as the source moved.
update public.listings set source_url = 'https://eapce.eac.int/' where id = 'e-eapce-2027' and source_url like '%eapce.eac.int/index.php%';
