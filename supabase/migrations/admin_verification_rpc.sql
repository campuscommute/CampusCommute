-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  1. admin_review_verification() — SECURITY DEFINER bypasses RLS
--  2. support_tickets table (if not already created)
-- ============================================================

-- ── 1. Admin verify/reject function (bypasses RLS) ───────────────────────────
CREATE OR REPLACE FUNCTION public.admin_review_verification(
  p_profile_id uuid,
  p_action     text   -- 'approve' or 'reject'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text;
BEGIN
  -- Verify caller is admin
  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = auth.uid() OR auth_id = auth.uid()
  LIMIT 1;

  IF v_caller_role != 'admin' THEN
    RAISE EXCEPTION 'Only admins can review verifications.';
  END IF;

  IF p_action = 'approve' THEN
    UPDATE public.profiles
    SET
      verification_status = 'approved',
      is_verified         = true,
      verified_at         = now()
    WHERE id = p_profile_id;
  ELSE
    UPDATE public.profiles
    SET
      verification_status = 'rejected',
      is_verified         = false
    WHERE id = p_profile_id;
  END IF;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_review_verification(uuid, text) TO authenticated, anon;

-- ── 2. Support tickets table (safe to re-run) ────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  name          text NOT NULL,
  email         text,
  phone         text,
  category      text NOT NULL CHECK (category IN (
                  'Booking Issue','Payment Issue','Driver Complaint',
                  'Account Problem','Verification Help','Safety Concern',
                  'App Bug','Other')),
  subject       text NOT NULL,
  message       text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
  status        text NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open','in_progress','resolved','closed')),
  priority      text NOT NULL DEFAULT 'normal'
                  CHECK (priority IN ('low','normal','high','urgent')),
  admin_reply   text,
  replied_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  replied_at    timestamptz,
  created_at    timestamptz DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_tickets_user_idx    ON public.support_tickets(user_id);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx  ON public.support_tickets(status);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tickets_select_own"  ON public.support_tickets;
DROP POLICY IF EXISTS "tickets_insert_any"  ON public.support_tickets;
DROP POLICY IF EXISTS "tickets_update_own"  ON public.support_tickets;
DROP POLICY IF EXISTS "tickets_admin_all"   ON public.support_tickets;

CREATE POLICY "tickets_select_own" ON public.support_tickets FOR SELECT
  USING (auth.uid() = user_id OR EXISTS (
    SELECT 1 FROM public.profiles WHERE (id = auth.uid() OR auth_id = auth.uid()) AND id = user_id));

CREATE POLICY "tickets_insert_any" ON public.support_tickets FOR INSERT
  WITH CHECK (true);

CREATE POLICY "tickets_update_own" ON public.support_tickets FOR UPDATE
  USING (auth.uid() = user_id OR EXISTS (
    SELECT 1 FROM public.profiles WHERE (id = auth.uid() OR auth_id = auth.uid()) AND id = user_id));

CREATE POLICY "tickets_admin_all" ON public.support_tickets FOR ALL
  USING (coalesce(auth.jwt()->'app_metadata'->>'role','') = 'admin');

-- Verify
SELECT 'support_tickets created: ' || count(*) FROM public.support_tickets;
SELECT 'admin_review_verification ready' AS status;
