-- ============================================================
--  MIGRATION: banned_numbers
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================

-- ── Banned phone numbers table ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.banned_numbers (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  phone       text NOT NULL UNIQUE,
  reason      text,
  banned_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS banned_numbers_phone_idx ON public.banned_numbers(phone);

ALTER TABLE public.banned_numbers ENABLE ROW  LEVEL SECURITY;

-- Only admins can read/write banned numbers
DROP POLICY IF EXISTS "banned_admin_all" ON public.banned_numbers;
CREATE POLICY "banned_admin_all"
  ON public.banned_numbers FOR ALL
  USING (coalesce(auth.jwt()->'app_metadata'->>'role','') = 'admin');

-- ── Function: delete user + ban their number atomically ───────────────────────
CREATE OR REPLACE FUNCTION public.admin_delete_and_ban_user(
  p_profile_id  uuid,
  p_reason      text DEFAULT 'Banned by admin'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone text;
  v_auth_id uuid;
BEGIN
  -- Get phone + auth session uid
  SELECT phone, COALESCE(auth_id, id)
  INTO v_phone, v_auth_id
  FROM public.profiles
  WHERE id = p_profile_id;

  -- Ban the phone number
  IF v_phone IS NOT NULL THEN
    INSERT INTO public.banned_numbers (phone, reason, banned_by)
    VALUES (v_phone, p_reason, (
      SELECT id FROM public.profiles
      WHERE id = auth.uid() OR auth_id = auth.uid()
      LIMIT 1
    ))
    ON CONFLICT (phone) DO UPDATE SET reason = p_reason;
  END IF;

  -- Delete the profile (cascades to rides, bookings, messages)
  DELETE FROM public.profiles WHERE id = p_profile_id;

  -- Delete from auth.users
  DELETE FROM auth.users WHERE id = v_auth_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_and_ban_user(uuid, text) TO authenticated, anon;

-- ── Function: check if a phone is banned (called at sign-up / sign-in) ────────
CREATE OR REPLACE FUNCTION public.is_phone_banned(p_phone text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
BEGIN
  v_clean := regexp_replace(p_phone, '[^0-9]', '', 'g');
  RETURN EXISTS (
    SELECT 1 FROM public.banned_numbers
    WHERE regexp_replace(phone, '[^0-9]', '', 'g') = v_clean
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_phone_banned(text) TO authenticated, anon;
