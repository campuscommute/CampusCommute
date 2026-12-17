-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--  This is the FINAL fix for booking insertion.
-- ============================================================

-- Create a SECURITY DEFINER function that handles all booking logic
-- bypassing RLS completely
CREATE OR REPLACE FUNCTION public.book_ride(
  p_ride_id      uuid,
  p_passenger_id uuid,
  p_seats        int     DEFAULT 1,
  p_otp          text    DEFAULT ''
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ride        rides%rowtype;
  v_booking_id  uuid;
  v_otp         text;
  v_booking     json;
BEGIN
  -- Get ride info
  SELECT * INTO v_ride FROM public.rides WHERE id = p_ride_id;
  
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ride not found.';
  END IF;
  
  IF v_ride.driver_id = p_passenger_id THEN
    RAISE EXCEPTION 'You cannot book your own ride.';
  END IF;
  
  IF v_ride.available_seats < p_seats THEN
    RAISE EXCEPTION 'Only % seat(s) available.', v_ride.available_seats;
  END IF;

  -- Use provided OTP or generate new one
  v_otp := CASE WHEN p_otp != '' THEN p_otp
                ELSE lpad(floor(random() * 9000 + 1000)::text, 4, '0')
           END;

  -- Delete any existing booking for this ride+passenger (clean slate)
  DELETE FROM public.bookings
  WHERE ride_id = p_ride_id AND passenger_id = p_passenger_id;

  -- Insert fresh booking
  INSERT INTO public.bookings (
    ride_id, passenger_id, seats_booked, total_amount,
    original_price, otp, otp_verified, status, counter_offer_status
  ) VALUES (
    p_ride_id, p_passenger_id, p_seats,
    v_ride.price_per_seat * p_seats,
    v_ride.price_per_seat,
    v_otp, false, 'confirmed', 'none'
  )
  RETURNING id INTO v_booking_id;

  -- Decrement available seats
  UPDATE public.rides
  SET available_seats = available_seats - p_seats
  WHERE id = p_ride_id;

  -- Return booking data as JSON
  SELECT row_to_json(b) INTO v_booking
  FROM public.bookings b
  WHERE b.id = v_booking_id;

  RETURN v_booking;
END;
$$;

GRANT EXECUTE ON FUNCTION public.book_ride(uuid, uuid, int, text) TO authenticated, anon;

-- Verify
SELECT 'book_ride function created successfully' AS status;
