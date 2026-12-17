-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Fixes: passengers cannot see their own bookings in My Rides
--  The SELECT policy needs the auth_id bridge
-- ============================================================

DROP POLICY IF EXISTS "bookings_select_parties" ON public.bookings;

CREATE POLICY "bookings_select_parties"
  ON public.bookings FOR SELECT
  USING (
    -- Passenger: direct uid match
    auth.uid() = passenger_id
    -- Passenger: via auth_id bridge
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = passenger_id AND auth_id = auth.uid()
    )
    -- Driver: direct uid match
    OR auth.uid() = (SELECT driver_id FROM public.rides WHERE id = ride_id)
    -- Driver: via auth_id bridge
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE auth_id = auth.uid()
        AND id = (SELECT driver_id FROM public.rides WHERE id = ride_id)
    )
  );

-- Verify
SELECT policyname FROM pg_policies 
WHERE tablename = 'bookings' AND cmd = 'SELECT';
