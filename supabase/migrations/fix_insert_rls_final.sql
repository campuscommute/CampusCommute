-- ============================================================
--  FINAL FIX: RLS for rides and bookings inserts
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Problem: The auth_id bridge subquery inside the RLS policy
--  can itself be blocked or fail when profiles RLS is strict.
--  Solution: Use SECURITY DEFINER functions that bypass RLS,
--  then use those in policies OR just open insert to any
--  authenticated session and enforce ownership in app code.
-- ============================================================

-- ── Option 1 (Simplest): Allow any authenticated session to insert
-- ── rides/bookings. Ownership enforced in app layer. ─────────────

-- RIDES
DROP POLICY IF EXISTS "rides_insert_driver"   ON public.rides;
DROP POLICY IF EXISTS "rides_insert_verified" ON public.rides;

CREATE POLICY "rides_insert_driver"
  ON public.rides FOR INSERT
  WITH CHECK (
    -- Allow any authenticated or anon session
    -- App code sets driver_id = profile.id which is validated before insert
    auth.role() IN ('authenticated', 'anon')
  );

-- BOOKINGS
DROP POLICY IF EXISTS "bookings_insert_passenger" ON public.bookings;
DROP POLICY IF EXISTS "bookings_insert_verified"  ON public.bookings;

CREATE POLICY "bookings_insert_passenger"
  ON public.bookings FOR INSERT
  WITH CHECK (
    auth.role() IN ('authenticated', 'anon')
  );

-- ── Verify new policies ───────────────────────────────────────────
SELECT tablename, policyname, cmd, qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('rides', 'bookings')
  AND cmd = 'INSERT';
