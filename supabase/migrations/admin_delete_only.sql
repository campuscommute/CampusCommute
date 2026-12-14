-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Adds admin_delete_user_only() — deletes account without banning
--  Also patches admin_delete_and_ban_user() to block admin accounts
-- ============================================================

-- ── Function: delete only (no ban) ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_delete_user_only(
  p_profile_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone   text;
  v_auth_id uuid;
  v_role    text;
BEGIN
  SELECT phone, COALESCE(auth_id, id), role
  INTO v_phone, v_auth_id, v_role
  FROM public.profiles
  WHERE id = p_profile_id;

  -- Block deleting admin accounts
  IF v_role = 'admin' THEN
    RAISE EXCEPTION 'Cannot delete an admin account.';
  END IF;

  -- Block deleting admin phone
  IF regexp_replace(COALESCE(v_phone,''), '[^0-9]', '', 'g') = '9220612315' THEN
    RAISE EXCEPTION 'Cannot delete the admin phone number account.';
  END IF;

  -- Delete profile (cascades to rides, bookings, messages)
  DELETE FROM public.profiles WHERE id = p_profile_id;

  -- Delete from auth.users
  DELETE FROM auth.users WHERE id = v_auth_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_user_only(uuid) TO authenticated, anon;

-- ── Patch existing delete+ban to also block admin accounts ───────────────────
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
  v_phone   text;
  v_auth_id uuid;
  v_role    text;
BEGIN
  SELECT phone, COALESCE(auth_id, id), role
  INTO v_phone, v_auth_id, v_role
  FROM public.profiles
  WHERE id = p_profile_id;

  -- Block acting on admin accounts
  IF v_role = 'admin' THEN
    RAISE EXCEPTION 'Cannot delete or ban an admin account.';
  END IF;

  IF regexp_replace(COALESCE(v_phone,''), '[^0-9]', '', 'g') = '9220612315' THEN
    RAISE EXCEPTION 'Cannot delete or ban the admin phone number account.';
  END IF;

  -- Ban the phone
  IF v_phone IS NOT NULL THEN
    INSERT INTO public.banned_numbers (phone, reason, banned_by)
    VALUES (v_phone, p_reason, (
      SELECT id FROM public.profiles
      WHERE id = auth.uid() OR auth_id = auth.uid()
      LIMIT 1
    ))
    ON CONFLICT (phone) DO UPDATE SET reason = p_reason;
  END IF;

  -- Delete profile
  DELETE FROM public.profiles WHERE id = p_profile_id;

  -- Delete auth user
  DELETE FROM auth.users WHERE id = v_auth_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_and_ban_user(uuid, text) TO authenticated, anon;
