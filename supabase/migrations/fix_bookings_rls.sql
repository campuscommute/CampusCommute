-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Fixes: "new row violates row-level security policy for bookings"
--  The insert policy only checked auth.uid() = passenger_id
--  but profile.id can differ from auth.uid() (anon session uid).
-- ============================================================

DROP POLICY IF EXISTS "bookings_insert_passenger"  ON public.bookings;
DROP POLICY IF EXISTS "bookings_insert_verified"   ON public.bookings;

CREATE POLICY "bookings_insert_passenger"
  ON public.bookings FOR INSERT
  WITH CHECK (
    -- Direct uid match
    auth.uid() = passenger_id
    -- Or via auth_id bridge (returning user on new device)
    OR EXISTS (
      SELECT 1 FROM public.profiles
      
      WHERE id = passenger_id
        AND auth_id = auth.uid()
    )
  );

-- Verify
SELECT policyname FROM pg_policies
WHERE tablename = 'bookings' AND policyname LIKE '%insert%';
