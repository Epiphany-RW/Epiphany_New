-- 0009: Admins can't change their own role, suspend themselves or delete
-- their own profile. Another admin has to do it. Enforced in the database so
-- it holds whatever the app or the API does. (The admin Edge Function, which
-- uses the service role and so has no auth.uid(), checks the same rule itself.)

create or replace function private.no_self_admin_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and auth.uid() = old.id then
    if tg_op = 'DELETE' then
      raise exception 'You can''t delete your own account here. Ask another admin.' using errcode = '42501';
    end if;
    if new.role is distinct from old.role then
      raise exception 'You can''t change your own role. Ask another admin.' using errcode = '42501';
    end if;
    if new.suspended is distinct from old.suspended then
      raise exception 'You can''t suspend or unsuspend yourself. Ask another admin.' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.no_self_admin_changes() from public;

drop trigger if exists profiles_no_self_admin_changes on public.profiles;
create trigger profiles_no_self_admin_changes before update or delete on public.profiles
  for each row execute function private.no_self_admin_changes();
