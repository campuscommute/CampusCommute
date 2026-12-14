-- ============================================================
--  MIGRATION: fix_admin_phone
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Fixes the admin profile that was created without a phone number.
--  Also sets up admin access properly via phone.
-- ============================================================

-- Step 1: Set phone on the admin profile (the UUID from your debug screen)
UPDATE public.profiles
SET
  phone = '9220612315',
  role  = 'admin'
WHERE id = '3b8f0ffc-f7a5-4ea8-aa6f-e306a4423376';

-- Step 2: Backfill the JWT app_metadata for this admin
UPDATE auth.users
SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', 'admin')
WHERE id = '3b8f0ffc-f7a5-4ea8-aa6f-e306a4423376';

-- Step 3: Verify
SELECT id, name, phone, role FROM public.profiles WHERE id = '3b8f0ffc-f7a5-4ea8-aa6f-e306a4423376';
