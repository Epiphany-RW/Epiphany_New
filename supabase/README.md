# Connecting Epiphany to Supabase

The web app (`web/`) uses Supabase for accounts, listings, bookings and photos.
Until you add the keys, it keeps running on this browser's storage only, and
in development a small yellow note in the corner says so.

You only need to do this once. It takes about 15 minutes.

## 1. Pick the project

**Recommended: make a new project.** The old project's anon key leaked into
the old repo's history, and its tables (users, events, products, experiences,
hotels, bookings) have a different shape.

1. Go to https://supabase.com/dashboard and sign in.
2. Click **New project**.
3. Name: `epiphany`. Region: the closest one to Rwanda that's offered (for
   example Frankfurt `eu-central-1` or Cape Town if listed). Pick a strong
   database password and keep it in your password manager.
4. Wait until the project finishes setting up.

**Reusing the old project instead?** First go to **Project Settings > API Keys**
and rotate (regenerate) the keys, because the old one leaked. Then in the SQL
Editor run this once, so the old bookings table is kept but out of the way:

```sql
alter table public.bookings rename to bookings_old;
```

The setup file stops with a clear message if you forget.

## 2. Create the tables

1. In the project, open **SQL Editor** (left menu) and click **New query**.
2. Open `supabase/migrations/0001_init.sql` from this repo, copy everything,
   paste it in, and click **Run**.
3. You should see "Success. No rows returned". Running it again is safe.
4. Do the same with the other files in `supabase/migrations/`, in number
   order: `0002_saved.sql` (the "Save for later" list), `0003_more_places.sql`
   (19 more real places), `0004_review_queue.sql` (4 confirmed events that
   wait in Admin > Review until you approve them) and `0005_admin.sql` (the
   admin area: suspending accounts, cancelling bookings, the overview numbers,
   "never delete the last admin" and event end dates),
   `0006_scraper_control.sql` (the Admin > Scraper tab: sources, settings and
   runs) and `0007_moderation.sql` (Grok checks listings: only the server or
   an admin can make a listing live), and so on up to the last file.
5. `0015_security_hardening.sql`: **deploy the web app first**, then run it.
   It stops signed-out visitors from reading some listing columns, and app
   builds from before it ask for all columns (`select *`), so they would
   fail to load listings. Its tests are in `supabase/tests/` (run them on a
   local database only, never on the real project). On any project other
   than production, also point it at that project's photo bucket:
   `update private.settings set value = '<project URL>/storage/v1/object/public/listing-photos/' where key = 'photo_base_url';`

This creates:
- `profiles` (one per account, made automatically when someone signs up),
- `operators` (business details for people who post),
- `listings` (events, places, items) with 24 real places already in it (5 from 0001, 19 from 0003),
- `bookings` (codes like `EP-7KQ2`),
- `saved` (listings people saved for later; each person sees only their own),
- the `listing-photos` storage bucket,
- and the access rules (row-level security) on every table.

Check: **Table Editor > listings** should show 28 rows (24 live places and 4 events waiting for review). **Storage** should show
a bucket called `listing-photos` marked Public.

## 3. Put the keys in the app

1. Go to **Project Settings > API Keys** (in some dashboards it's
   **Project Settings > API**).
2. Copy the **Project URL** (looks like `https://abcd1234.supabase.co`). It's
   also on the project's home page under **Connect**.
3. Copy the **publishable** key (starts with `sb_publishable_`). If you only
   see "anon" and "service_role", copy the **anon** one.
4. **Never copy the `service_role` / secret key into the web app.** It skips
   every access rule.
5. In the `web` folder, copy `.env.example` to a new file called `.env.local`
   and fill in:

```
VITE_SUPABASE_URL=https://abcd1234.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
```

6. Stop the dev server (Ctrl+C) and start it again with `npm run dev`. The
   yellow "no Supabase keys" note should be gone.

`.env.local` is ignored by git, so it won't be committed.

## 4. Auth settings

Open **Authentication > URL Configuration**:

- **Site URL:** `http://127.0.0.1:5173`
  (change it to the real domain when the site goes live).
- **Redirect URLs:** click **Add URL** and add each of these:
  - `http://127.0.0.1:5173/**`
  - `http://localhost:5173/**`
  - later, the live site, for example `https://your-domain/**`

Open **Authentication > Providers > Email** (in some dashboards it's
**Authentication > Sign In / Providers**):

- Keep **Email** enabled.
- **Confirm email**: leave it on for the real site. People then get a link
  after signing up and sign in after they click it. You can turn it off while
  testing so sign-up logs people straight in.
- Set the minimum password length to **8** to match the form.

Supabase's built-in email sender is only for testing (a few emails per hour).
Before launch, set up your own email sender under
**Authentication > Emails > SMTP Settings**.

## 5. Google sign-in (optional)

1. Go to https://console.cloud.google.com, create a project (or use one), then
   **APIs & Services > OAuth consent screen**: fill in the app name
   "Epiphany", your support email, and publish it.
2. **APIs & Services > Credentials > Create credentials > OAuth client ID**,
   type **Web application**.
   - **Authorized JavaScript origins:** `http://127.0.0.1:5173` (and the live
     domain later).
   - **Authorized redirect URIs:** the callback URL shown in Supabase under
     **Authentication > Providers > Google**. It looks like
     `https://abcd1234.supabase.co/auth/v1/callback`.
3. Copy the Google **Client ID** and **Client secret** into Supabase
   **Authentication > Providers > Google**, switch it on and save.
4. In `web/.env.local` add `VITE_SUPABASE_GOOGLE=1` and restart the dev
   server. A "Continue with Google" button appears on the sign-in page.

## 6. Make yourself an admin

Sign up in the app with your own email first. Then in the SQL Editor run
(with your email):

```sql
update public.profiles set role = 'admin' where email = 'you@example.com';
```

Sign out and in again. From then on you can make other people admins in the
app (Admin > Users > open the account > Make admin). Nobody can make
themselves admin, and the database refuses to demote, suspend or delete the
last active admin.

## 6b. Deploy the admin function

Some admin actions need more than the access rules allow: listing every
account with its sign-in email (also one whose profile is missing, which the
app marks "Profile missing" and can repair), changing someone's role,
suspending and deleting accounts. They run in a Supabase Edge Function,
`supabase/functions/admin/index.ts`. It checks that the caller is signed in
and has `role = 'admin'`, then uses the service role key **on Supabase's
server**. The key never goes to the browser.

Until it's deployed, the admin area still works, except: the Users list has
no "last sign-in" dates, and changing roles, suspending and deleting accounts
show "The admin server function isn't deployed yet".

One-time setup on your computer:

1. Install the Supabase CLI: https://supabase.com/docs/guides/cli (on Windows,
   `scoop install supabase`, or `npx supabase ...` instead of `supabase ...`).
2. In the repo folder run `supabase login` (opens the browser).
3. Link the project: `supabase link --project-ref <project-ref>` (the ref is
   the `abcd1234` part of your project URL).

Deploy (and again after any change to the function):

```
supabase functions deploy admin
```

Secrets: none to add. Supabase gives every Edge Function `SUPABASE_URL`,
`SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` automatically; check with
`supabase secrets list`. Don't put the service role key anywhere else. Keep
**Verify JWT** on (the default) for this function.

Check: open Admin > Users in the app. Accounts show a "Last sign-in" date.

## 6c. Deploy the listing check (Grok)

After an operator or admin saves a listing, the app calls the `moderate`
Edge Function (`supabase/functions/moderate/index.ts`). It runs the same
rules as the app, then asks xAI Grok whether the listing looks like a scam,
adult or hateful content, misleading, in the wrong category or fake.

- Grok says ok: the listing goes live.
- Grok flags it: it waits in **Admin > Review** with Grok's reasons, and the
  operator sees "An admin will look at this shortly".
- The rules fail: the operator gets the fixes, as before.
- The function or xAI is down: it waits in Review with "Automatic check
  unavailable".

Since `0007_moderation.sql`, operators can't make a listing live themselves;
only this function (with the service role key, on Supabase's server) or an
admin can.

1. Get an xAI API key at https://console.x.ai (API Keys).
2. Store it as a function secret. Type the key yourself; don't paste it into
   any file in this repo:

```
supabase secrets set XAI_API_KEY=your-key-here
```

   Optional, to change the model (default `grok-4.3`):
   `supabase secrets set XAI_MODEL=grok-4.3`

3. Deploy (and again after any change to the function):

```
supabase functions deploy moderate
```

Check: post a test listing as an operator. It should go live within a few
seconds. `supabase secrets list` shows `XAI_API_KEY` (the value stays
hidden). If listings all land in Review with "Automatic check unavailable",
the key is missing or wrong: see **Edge Functions > moderate > Logs** in the
dashboard.

## 7. Test accounts (optional, development only)

See `supabase/seed-test-users.md`.

## For the scraper (later)

The scraper runs on a server, not in the browser. It uses the
**service_role / secret** key, which skips the access rules, and inserts rows
into `listings` with `source = 'scraped'`. Keep that key in the server's own
secret settings only. Never put it in `web/.env.local` or anything starting
with `VITE_`.

## What is protected, in plain words

- Anyone can see live listings. Drafts, listings that need fixes and listings
  taken down are hidden from the public. Signed-out visitors don't get the
  operator's WhatsApp number, MoMo code or account id, and only owners and
  admins see a listing's check results and candidate photos.
- Only people with an operator profile can post, and only edit their own
  listings. The database fills in who posted it and their WhatsApp and MoMo
  details, so these can't be faked.
- Before a listing goes live, the database checks the key rules again (title,
  description, photo, location, date, price and so on).
- People see only their own bookings. Operators see bookings for their own
  listings. The database works out the booking total from the listing price.
- Admins can see and change everything: create, edit, take down and delete
  any listing, approve the review queue, edit or revoke operators, cancel
  bookings, change roles, suspend and delete accounts. An operator can't bring
  back a listing an admin took down.
- Listings go live only through the automatic check (the `moderate`
  function) or an admin. Whatever Grok flags waits for an admin.
- Suspended accounts can sign in and browse, but the database refuses their
  new listings, listing edits and bookings.
- There is always at least one active admin: the database refuses to demote,
  suspend or delete the last one.
- Bookings: at most 5 active bookings and 20 places or items per person on
  one listing, and 10 new bookings per person an hour (admins excepted).
- Photos: anyone can view them. Only operators and admins can upload, only
  into their own folder, not while suspended, at most 30 an hour and 300 in
  all. Files can't be replaced, and only admins delete them. An operator's
  listing can only use photos they uploaded here. Photos are resized on the phone before upload (max 1200 px,
  bucket limit 3 MB, JPG/PNG/WebP).
