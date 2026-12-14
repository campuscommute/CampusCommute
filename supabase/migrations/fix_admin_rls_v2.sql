-- ============================================================
--  MIGRATION: fix_admin_rls_v2
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================

-- ── Step 1: Trigger to sync profile.role → auth app_metadata ─────────────────
create or replace function public.sync_role_to_auth()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if OLD.role is distinct from NEW.role then
    update auth.users
    set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', NEW.role)
    where id = NEW.id;
  end if;
  return NEW;
end;
$$;

drop trigger if exists sync_role_to_auth_trigger on public.profiles;
create trigger sync_role_to_auth_trigger
  after update of role on public.profiles
  for each row execute function public.sync_role_to_auth();

-- ── Step 2: Backfill existing admin roles into auth.users now ─────────────────
update auth.users u
set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', p.role)
from public.profiles p
where p.id = u.id
  and p.role = 'admin';

-- ── Step 3: Fix RLS policies — JWT-based, no recursion ───────────────────────

-- profiles
drop policy if exists "profiles_admin_all" on public.profiles;
create policy "profiles_admin_all"
  on public.profiles for all
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin');

-- rides
drop policy if exists "rides_admin_all" on public.rides;
create policy "rides_admin_all"
  on public.rides for all
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin');

-- bookings
drop policy if exists "bookings_admin_all" on public.bookings;
create policy "bookings_admin_all"
  on public.bookings for all
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin');

-- reports
drop policy if exists "reports_admin_all" on public.reports;
create policy "reports_admin_all"
  on public.reports for all
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin');

-- support_tickets (only if the table exists — run support_tickets.sql first if needed)
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'support_tickets') then
    drop policy if exists "tickets_admin_all" on public.support_tickets;
    execute $p$
      create policy "tickets_admin_all"
        on public.support_tickets for all
        using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin')
    $p$;
  end if;
end $$;
