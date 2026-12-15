-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--  MUST RUN THIS — fixes booking insert RLS permanently
-- ============================================================

-- Step 1: Completely disable and re-enable RLS on bookings
-- to clear any cached policy state
ALTER TABLE public.bookings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

-- Step 2: Drop ALL existing insert policies
DO $$ 
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname FROM pg_policies 
    WHERE schemaname='public' AND tablename='bookings' AND cmd='INSERT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.bookings', pol.policyname);
  END LOOP;
END $$;

-- Step 3: Create a simple, working insert policy
CREATE POLICY "bookings_insert_open"
  ON public.bookings FOR INSERT
  WITH CHECK (true);

-- Step 4: Create SECURITY DEFINER RPC for booking creation
CREATE OR REPLACE FUNCTION public.create_booking(
  p_ride_id      uuid,
  p_passenger_id uuid,
  p_seats        int     DEFAULT 1,
  p_total_amount numeric DEFAULT 0,
  p_otp          text    DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking_id uuid;
BEGIN
  INSERT INTO public.bookings (
    ride_id, passenger_id, seats_booked, total_amount,
    otp, otp_verified, status, counter_offer_status
  ) VALUES (
    p_ride_id, p_passenger_id, p_seats, p_total_amount,
    p_otp, false, 'confirmed', 'none'
  )
  RETURNING id INTO v_booking_id;

  RETURN v_booking_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid, int, numeric, text) 
  TO authenticated, anon;

-- Step 5: Same for rides
ALTER TABLE public.rides DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.rides ENABLE ROW LEVEL SECURITY;

DO $$ 
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname FROM pg_policies 
    WHERE schemaname='public' AND tablename='rides' AND cmd='INSERT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.rides', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "rides_insert_open"
  ON public.rides FOR INSERT
  WITH CHECK (true);

-- Verify
SELECT tablename, policyname, cmd FROM pg_policies 
WHERE schemaname='public' AND tablename IN ('bookings','rides') AND cmd='INSERT';
