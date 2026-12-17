-- ============================================================
--  auto_verify_rpc.sql
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Replaces manual verification flow with AI-driven automation:
--   - ai_status = 'passed'     → auto-approve immediately
--   - ai_status = 'suspicious' → flag for admin manual review
--   - ai_status = 'skipped'    → send to admin (keys not configured)
--   - ai_status = 'failed'     → reject immediately (blocked in UI too)
-- ============================================================

CREATE OR REPLACE FUNCTION public.submit_verification_with_ai(
  p_user_id        uuid,
  p_auth_uid       uuid,
  p_college        text,
  p_enrollment_no  text    DEFAULT '',
  p_college_id_url text    DEFAULT '',
  p_selfie_url     text    DEFAULT '',
  p_ai_status      text    DEFAULT 'skipped',   -- 'passed'|'suspicious'|'skipped'|'failed'
  p_ai_detail      text    DEFAULT ''
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile_id        uuid;
  v_verification_status text;
  v_is_verified       boolean;
  v_verified_at       timestamptz;
  v_result            json;
BEGIN
  -- Find profile
  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE id = p_user_id
     OR id = p_auth_uid
     OR auth_id = p_auth_uid
     OR auth_id = p_user_id
  LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Profile not found.';
  END IF;

  -- Decide outcome based on AI result
  IF p_ai_status = 'passed' THEN
    -- Auto-approve — no admin needed
    v_verification_status := 'approved';
    v_is_verified         := true;
    v_verified_at         := now();
  ELSIF p_ai_status = 'failed' THEN
    -- Hard reject — block submission
    RAISE EXCEPTION 'Verification rejected: %', COALESCE(NULLIF(p_ai_detail,''), 'AI check failed. Please retake your selfie.');
  ELSE
    -- suspicious or skipped → send to admin queue
    v_verification_status := 'pending';
    v_is_verified         := false;
    v_verified_at         := NULL;
  END IF;

  -- Update profile
  UPDATE public.profiles SET
    college             = p_college,
    enrollment_no       = CASE WHEN p_enrollment_no  != '' THEN p_enrollment_no  ELSE enrollment_no  END,
    college_id_url      = CASE WHEN p_college_id_url != '' THEN p_college_id_url ELSE college_id_url END,
    selfie_url          = CASE WHEN p_selfie_url     != '' THEN p_selfie_url     ELSE selfie_url     END,
    verification_status = v_verification_status,
    is_verified         = v_is_verified,
    verified_at         = v_verified_at,
    ai_check_status     = p_ai_status,
    ai_check_detail     = CASE WHEN p_ai_detail != '' THEN p_ai_detail ELSE ai_check_detail END,
    ai_checked_at       = now(),
    -- Link auth session
    auth_id             = CASE WHEN auth_id IS NULL THEN p_auth_uid ELSE auth_id END
  WHERE id = v_profile_id;

  -- Return updated profile as JSON
  SELECT row_to_json(p) INTO v_result
  FROM public.profiles p
  WHERE p.id = v_profile_id;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_verification_with_ai(uuid, uuid, text, text, text, text, text, text)
  TO authenticated, anon;

SELECT 'submit_verification_with_ai ready' AS status;
