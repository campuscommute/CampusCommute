-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Fixes both:
--  1. "violates RLS for rides"    — rides_insert_driver
--  2. "violates RLS for bookings" — bookings_insert_passenger
--
--  Root cause: profile.id is used as driver_id/passenger_id but
--  auth.uid() is a different anon session UID. The bridge is
--  profiles.auth_id = auth.uid().
-- ============================================================

-- ── RIDES insert policy ───────────────────────────────────────────────────────
DROP POLICY IF EXISTS "rides_insert_driver"   ON public.rides;
DROP POLICY IF EXISTS "rides_insert_verified" ON public.rides;

CREATE POLICY "rides_insert_driver"
  ON public.rides FOR INSERT
  WITH CHECK (
    -- Direct match (profile.id = auth.uid() on first login)
    auth.uid() = driver_id
    -- Bridge match (returning user: profile.auth_id = auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = driver_id
        AND auth_id = auth.uid()
    )
  );

-- ── BOOKINGS insert policy ────────────────────────────────────────────────────
DROP POLICY IF EXISTS "bookings_insert_passenger" ON public.bookings;
DROP POLICY IF EXISTS "bookings_insert_verified"  ON public.bookings;

CREATE POLICY "bookings_insert_passenger"
  ON public.bookings FOR INSERT
  WITH CHECK (
    auth.uid() = passenger_id
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = passenger_id
        AND auth_id = auth.uid()
    )
  );

-- ── Verify ────────────────────────────────────────────────────────────────────
SELECT tablename, policyname
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('rides', 'bookings')
  AND policyname LIKE '%insert%';
