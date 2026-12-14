-- ============================================================
--  Run this in: Supabase Dashboard → SQL Editor → New Query → Run
--  Sets admin role for the current profile ID
-- ============================================================

-- Set admin role
UPDATE public.profiles 
SET role = 'admin' 
WHERE id = '98785d81-35ee-4816-b4aa-77b61314543b';

-- Also backfill JWT so RLS works immediately
UPDATE auth.users
SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', 'admin')
WHERE id = '98785d81-35ee-4816-b4aa-77b61314543b';

-- Make it permanent — trigger to keep role in JWT whenever role changes
CREATE OR REPLACE FUNCTION public.sync_role_to_auth()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.role IS DISTINCT FROM NEW.role THEN
    UPDATE auth.users
    SET raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', NEW.role)
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_role_to_auth_trigger ON public.profiles;
CREATE TRIGGER sync_role_to_auth_trigger
  AFTER UPDATE OF role ON public.profiles
  FOR each ROW EXECUTE FUNCTION public.sync_role_to_auth();

-- Verify
SELECT id, name, phone, role FROM public.profiles WHERE id = '98785d81-35ee-4816-b4aa-77b61314543b';
