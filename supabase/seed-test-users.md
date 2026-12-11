# Test accounts (Visitor, Operator, Admin)

The sign-in page has three "Test" buttons. With Supabase connected, they sign
in to three real accounts:

| Button   | Email                   | What it can do                |
|----------|-------------------------|-------------------------------|
| Visitor  | `visitor@test.invalid`  | Book, see own bookings        |
| Operator | `operator@test.invalid` | Post listings, see their bookings |
| Admin    | `admin@test.invalid`    | Everything, take listings down |

All three use the same password, which the app reads from
`VITE_TEST_PASSWORD` in `web/.env.local`. The buttons are hidden when that
line is empty.

> **Important.** Anything starting with `VITE_` is built into the website's
> code, so anyone who opens the site can find it. Only set
> `VITE_TEST_PASSWORD` on your own computer. **Never set it on the live
> site**: the admin test account is a real admin. Best of all, create the
> test accounts only in a separate test project, not the one real users use.

## 1. Choose a password

Make a long random password (for example from your password manager, 20+
characters). You'll use it in steps 2 and 4.

## 2. Create the three users

In the Supabase dashboard: **Authentication > Users > Add user > Create new
user**. For each of the three emails above:

- Email: the address from the table
- Password: the password from step 1
- Tick **Auto Confirm User** (these addresses can't receive email)
- Click **Create user**

If Supabase refuses the `.invalid` address, stop and tell the back-end
developer; the address is set in one place (`web/src/lib/store-remote.ts`,
`testSignIn`) and can be changed.

## 3. Give them names, the operator profile and the admin role

**SQL Editor > New query**, paste and **Run**:

```sql
update public.profiles set name = 'Test Visitor'  where email = 'visitor@test.invalid';
update public.profiles set name = 'Test Operator' where email = 'operator@test.invalid';
update public.profiles set name = 'Test Admin', role = 'admin' where email = 'admin@test.invalid';

-- Test operator profile. The phone is a placeholder, and there is no MoMo
-- merchant code on purpose, so nobody can be asked to pay a real number.
insert into public.operators (user_id, business, kinds, phone, whatsapp, merchant_code)
select id, 'Test Operator Co (sample)', '{event,place,item}', '250780000000', null, null
from public.profiles
where email = 'operator@test.invalid'
on conflict (user_id) do nothing;

-- Check: should list 3 rows, one with role = admin.
select email, name, role from public.profiles where email like '%@test.invalid';
```

## 4. Turn the buttons on

In `web/.env.local` add:

```
VITE_TEST_PASSWORD=the-password-from-step-1
```

Restart the dev server (`npm run dev`). The three Test buttons appear under
the sign-in form.

## Before launch

Listings posted by the test operator are real rows and show publicly once
live. Before launch, delete them and the test users:

```sql
delete from public.listings
where operator_id in (select id from public.profiles where email like '%@test.invalid');
```

Then delete the three users under **Authentication > Users** (their profile,
operator and booking rows are removed with them).
