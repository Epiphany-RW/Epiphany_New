-- Epiphany: Grok checks listings; only the server or an admin can make one live.
--
-- Run after 0006_scraper_control.sql. Safe to run more than once.
--
-- How a listing goes live now:
--   1. The app runs the rules (web/src/lib/check.ts). Fail: 'needs_fixes'.
--   2. Pass: the app saves it as 'pending_review' and calls the "moderate"
--      Edge Function (supabase/functions/moderate).
--   3. That function runs the rules again and asks xAI Grok. Grok says ok:
--      'live'. Grok flags it, or can't be reached: it stays 'pending_review'
--      with the reasons in check_result.flags, and an admin decides in
--      Admin > Review.
--
-- This migration:
--   * lets operators save 'pending_review' (0001 refused it),
--   * drops the location rule for shop items sent by delivery, and
--   * stops operators setting 'live' themselves. If they try (an old app, or
--     a hand-made request), the row is saved as 'pending_review' instead.
--     Admins, the service role (the moderate function, the scraper) and
--     database-internal updates (operator name sync, stock) are unaffected.
--     An operator can still save a live listing when nothing but status,
--     check_result and updated_at changes.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. private.listings_guard (0001): allow 'pending_review' for operators.
--    Patched in place so the rest of the function stays as 0001 (and 0005)
--    left it. Running this again changes nothing.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare def text;
begin
  def := pg_get_functiondef('private.listings_guard()'::regprocedure);
  if position('if new.status in (''removed'', ''pending_review'') then' in def) > 0 then
    def := replace(def,
      'if new.status in (''removed'', ''pending_review'') then',
      'if new.status = ''removed'' then');
    execute def;
  end if;
end $$;

-- Same function: shop items sent by delivery don't need a location (pickup-
-- only items, events and places still do), matching web/src/lib/check.ts.
do $$
declare def text;
begin
  def := pg_get_functiondef('private.listings_guard()'::regprocedure);
  if position($a$if new.lat is null or new.lng is null or coalesce(btrim(new.address), '') = '' then$a$ in def) > 0 then
    def := replace(def,
      $a$if new.lat is null or new.lng is null or coalesce(btrim(new.address), '') = '' then$a$,
      $b$if not (new.type = 'item' and coalesce(new.delivery, false)) and (new.lat is null or new.lng is null or coalesce(btrim(new.address), '') = '') then$b$);
    execute def;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Only the server or an admin sets 'live'.
--    Runs after listings_guard (triggers fire in name order).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function private.listings_moderation_gate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from 'live' then
    return new;
  end if;
  -- Trusted: the SQL editor and service role (no auth.uid), admins, and
  -- updates made inside security-definer functions (current_user = owner).
  if (select auth.uid()) is null or private.is_admin() or current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  -- A live listing saved again with no real change stays live.
  if tg_op = 'UPDATE' and old.status = 'live'
     and (to_jsonb(new) - array['updated_at', 'status', 'check_result'])
       = (to_jsonb(old) - array['updated_at', 'status', 'check_result']) then
    return new;
  end if;
  new.status := 'pending_review';
  new.check_result := jsonb_build_object(
    'pass', true, 'fixes', '[]'::jsonb, 'flags', jsonb_build_array('Waiting for the automatic check.'));
  return new;
end;
$$;

drop trigger if exists listings_moderation_gate on public.listings;
create trigger listings_moderation_gate before insert or update on public.listings
  for each row execute function private.listings_moderation_gate();
