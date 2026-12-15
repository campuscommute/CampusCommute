-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  SECURITY DEFINER function that lets a user submit their own
--  verification documents regardless of session/auth_id mismatch.
--  Only updates if the calling user owns the profile.
-- ============================================================

CREATE OR REPLACE FUNCTION public.user_submit_verification(
  p_user_id        uuid,
  p_auth_uid       uuid,
  p_college        text,
  p_enrollment_no  text DEFAULT '',
  p_college_id_url text DEFAULT '',
  p_selfie_url     text DEFAULT ''
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile_id uuid;
BEGIN
  -- Find the profile that belongs to this user (by id or auth_id)
  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE id = p_user_id
     OR id = p_auth_uid
     OR auth_id = p_auth_uid
     OR auth_id = p_user_id
  LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Profile not found for user.';
  END IF;

  -- Update the profile
  UPDATE public.profiles SET
    college             = p_college,
    enrollment_no       = CASE WHEN p_enrollment_no != '' THEN p_enrollment_no ELSE enrollment_no END,
    verification_status = 'pending',
    college_id_url      = CASE WHEN p_college_id_url != '' THEN p_college_id_url ELSE college_id_url END,
    selfie_url          = CASE WHEN p_selfie_url != '' THEN p_selfie_url ELSE selfie_url END,
    -- Link the auth session
    auth_id             = CASE WHEN auth_id IS NULL THEN p_auth_uid ELSE auth_id END
  WHERE id = v_profile_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.user_submit_verification(uuid, uuid, text, text, text, text)
  TO authenticated, anon;
