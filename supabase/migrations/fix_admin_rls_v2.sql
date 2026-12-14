-- ============================================================
--  MIGRATION: fix_admin_rls_v2
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  PROBLEM: profiles_admin_all queried profiles FROM INSIDE a
--  profiles policy → infinite recursion.
--
--  FIX: use auth.jwt() raw claim (no table lookup needed) for
--  admin check. We store role in auth.users.raw_app_meta_data
--  via a trigger so it's always current in the JWT.
-- ============================================================

-- ── Step 1: Function to sync profile.role → auth app_metadata ────────────────
-- This ensures the JWT always carries the current role from the DB.
create or replace function public.sync_role_to_auth()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Only sync when role changes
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

-- ── Step 2: Immediately sync current admin role to auth.users ─────────────────
update auth.users u
set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', p.role)
from public.profiles p
where p.id = u.id
  and p.role = 'admin';

-- ── Step 3: Drop the recursive policies and replace with JWT-based ones ────────

-- profiles
drop policy if exists "profiles_admin_all" on public.profiles;
create policy "profiles_admin_all"
  on public.profiles for all
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
  );

-- rides
drop policy if exists "rides_admin_all" on public.rides;
create policy "rides_admin_all"
  on public.rides for all
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
  );

-- bookings
drop policy if exists "bookings_admin_all" on public.bookings;
create policy "bookings_admin_all"
  on public.bookings for all
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
  );

-- reports
drop policy if exists "reports_admin_all" on public.reports;
create policy "reports_admin_all"
  on public.reports for all
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
  );

-- support_tickets
drop policy if exists "tickets_admin_all" on public.support_tickets;
create policy "tickets_admin_all"
  on public.support_tickets for all
  using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
  );

-- ── Step 4: Verify — should return your profile with role='admin' ─────────────
-- select id, role, raw_app_meta_data from auth.users where raw_app_meta_data->>'role' = 'admin';

-- ── IMPORTANT after running this SQL ─────────────────────────────────────────
-- Sign out and sign back in so your session gets a new JWT that
-- carries app_metadata.role = 'admin'. Only needed once.
