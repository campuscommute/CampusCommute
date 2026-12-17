-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--  Fixes: "Could not send message. Make sure you are signed in."
-- ============================================================

-- Drop old restrictive insert policy
DROP POLICY IF EXISTS "messages_insert_own" ON public.messages;

-- New: allow any session to insert messages (open insert)
CREATE POLICY "messages_insert_own"
  ON public.messages FOR INSERT
  WITH CHECK (true);

-- Also fix SELECT so messages are visible
DROP POLICY IF EXISTS "messages_select_parties" ON public.messages;

CREATE POLICY "messages_select_parties"
  ON public.messages FOR SELECT
  USING (
    auth.uid() = sender_id
    OR auth.uid() = receiver_id
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id IN (sender_id, receiver_id)
        AND auth_id = auth.uid()
    )
  );

SELECT 'messages RLS fixed' AS status;
