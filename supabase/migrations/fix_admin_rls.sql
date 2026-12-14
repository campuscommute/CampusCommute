-- ============================================================
--  MIGRATION: fix_admin_rls
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Problem: profiles_admin_all checks JWT user_metadata.role claim,
--  but when you set role='admin' in the DB after the session was
--  created, the existing JWT doesn't carry the claim yet.
--  Result: approve/reject silently returns 0 rows.
--
--  Fix: replace the JWT-based admin policy with a DB-role check
--  (subquery on profiles table) for all tables.
-- ============================================================

-- ── profiles ──────────────────────────────────────────────────────────────────
drop policy if exists "profiles_admin_all" on public.profiles;

create policy "profiles_admin_all"
  on public.profiles for all
  using (
    exists (
      select 1 from public.profiles p
      where (p.id = auth.uid() or p.auth_id = auth.uid())
        and p.role = 'admin'
    )
  );

-- ── rides ─────────────────────────────────────────────────────────────────────
drop policy if exists "rides_admin_all" on public.rides;

create policy "rides_admin_all"
  on public.rides for all
  using (
    exists (
      select 1 from public.profiles p
      where (p.id = auth.uid() or p.auth_id = auth.uid())
        and p.role = 'admin'
    )
  );

-- ── bookings ──────────────────────────────────────────────────────────────────
drop policy if exists "bookings_admin_all" on public.bookings;

create policy "bookings_admin_all"
  on public.bookings for all
  using (
    exists (
      select 1 from public.profiles p
      where (p.id = auth.uid() or p.auth_id = auth.uid())
        and p.role = 'admin'
    )
  );

-- ── reports ───────────────────────────────────────────────────────────────────
drop policy if exists "reports_admin_all" on public.reports;

create policy "reports_admin_all"
  on public.reports for all
  using (
    exists (
      select 1 from public.profiles p
      where (p.id = auth.uid() or p.auth_id = auth.uid())
        and p.role = 'admin'
    )
  );

-- ── support_tickets ───────────────────────────────────────────────────────────
drop policy if exists "tickets_admin_all" on public.support_tickets;

create policy "tickets_admin_all"
  on public.support_tickets for all
  using (
    exists (
      select 1 from public.profiles p
      where (p.id = auth.uid() or p.auth_id = auth.uid())
        and p.role = 'admin'
    )
  );

-- ── Verify ────────────────────────────────────────────────────────────────────
-- select policyname, tablename from pg_policies
-- where policyname like '%admin%' and schemaname = 'public';
