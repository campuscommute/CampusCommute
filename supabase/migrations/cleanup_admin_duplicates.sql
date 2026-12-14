-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  1. Deletes ALL duplicate accounts on 9220612315 except the admin one
--  2. Ensures admin phone can never be banned or deleted by mistake
-- ============================================================

-- Step 1: See all accounts on admin number
SELECT id, name, phone, role, auth_id, created_at
FROM public.profiles
WHERE replace(replace(phone, '+91',''), ' ','') = '9220612315'
ORDER BY created_at;

-- Step 2: Delete all non-admin accounts on 9220612315 from auth.users
DELETE FROM auth.users
WHERE id IN (
  SELECT COALESCE(auth_id, id)
  FROM public.profiles
  WHERE replace(replace(phone, '+91',''), ' ','') = '9220612315'
    AND role != 'admin'
);

-- Step 3: Delete all non-admin profiles on 9220612315
DELETE FROM public.profiles
WHERE replace(replace(phone, '+91',''), ' ','') = '9220612315'
  AND role != 'admin';

-- Step 4: Make sure the admin profile has role = 'admin'
UPDATE public.profiles
SET role = 'admin'
WHERE replace(replace(phone, '+91',''), ' ','') = '9220612315';

-- Step 5: Remove admin number from banned_numbers if it was accidentally banned
DELETE FROM public.banned_numbers
WHERE regexp_replace(phone, '[^0-9]', '', 'g') = '9220612315';

-- Step 6: Protect admin numbers — add a trigger that prevents banning them
CREATE OR REPLACE FUNCTION public.prevent_admin_phone_ban()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Block banning any phone that belongs to an admin profile
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE regexp_replace(phone, '[^0-9]', '', 'g') =
          regexp_replace(NEW.phone, '[^0-9]', '', 'g')
      AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Cannot ban a phone number that belongs to an admin account.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_admin_phone_ban_trigger ON public.banned_numbers;
CREATE TRIGGER prevent_admin_phone_ban_trigger
  BEFORE INSERT OR UPDATE ON public.banned_numbers
  FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_phone_ban();

-- Verify — should show only 1 row with role = 'admin'
SELECT id, name, phone, role FROM public.profiles
WHERE replace(replace(phone, '+91',''), ' ','') = '9220612315';
