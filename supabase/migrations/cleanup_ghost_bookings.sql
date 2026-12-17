-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  1. Shows all bookings so you can see what's there
--  2. Cleans up ghost bookings (passenger_id not in profiles)
--  3. Cleans up duplicate bookings (keep newest per ride+passenger)
-- ============================================================

-- Step 1: See all bookings
SELECT 
  b.id,
  b.ride_id,
  b.passenger_id,
  b.status,
  b.otp,
  b.created_at,
  p.name as passenger_name,
  p.phone as passenger_phone
FROM public.bookings b
LEFT JOIN public.profiles p ON p.id = b.passenger_id
ORDER BY b.created_at DESC
LIMIT 20;

-- Step 2: Delete ghost bookings where passenger_id doesn't exist in profiles
DELETE FROM public.bookings
WHERE passenger_id NOT IN (SELECT id FROM public.profiles);

-- Step 3: Delete duplicate bookings — keep only the most recent per ride+passenger
DELETE FROM public.bookings
WHERE id NOT IN (
  SELECT DISTINCT ON (ride_id, passenger_id) id
  FROM public.bookings
  ORDER BY ride_id, passenger_id, created_at DESC
);

-- Step 4: Show what's left
SELECT 
  b.id,
  b.status,
  b.otp,
  p.name as passenger,
  r.from_label || ' → ' || r.to_label as route
FROM public.bookings b
LEFT JOIN public.profiles p ON p.id = b.passenger_id  
LEFT JOIN public.rides r ON r.id = b.ride_id
ORDER BY b.created_at DESC
LIMIT 10;
