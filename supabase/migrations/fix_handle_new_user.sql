-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Fixes handle_new_user trigger to NOT create ghost profile rows
--  when signInAnonymously() is called during sign-in flow.
--  Only creates a profile if the user has metadata (name/phone).
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name  text;
  v_phone text;
BEGIN
  -- Only create a profile if user has real metadata (not anonymous sign-in)
  v_name  := coalesce(NEW.raw_user_meta_data->>'name', '');
  v_phone := coalesce(NEW.raw_user_meta_data->>'phone', '');

  -- Skip ghost profile creation for anonymous sessions with no metadata
  IF v_name = '' AND v_phone = '' THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.profiles (id, name, email, phone, gender, college)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data->>'name', 'User'),
    coalesce(NEW.raw_user_meta_data->>'real_email', NEW.email),
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'gender',
    NEW.raw_user_meta_data->>'college'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Clean up existing ghost profiles safely
DELETE FROM auth.users
WHERE id IN (
  SELECT p.id FROM public.profiles p
  WHERE (p.name = 'User' OR p.name IS NULL OR p.name = '')
    AND (p.phone IS NULL OR p.phone = '')
    AND p.role = 'student'
);

DELETE FROM public.profiles
WHERE (name = 'User' OR name IS NULL OR name = '')
  AND (phone IS NULL OR phone = '')
  AND role = 'student';

SELECT 'Ghost profiles cleaned. Remaining: ' || count(*) FROM public.profiles;
