-- ============================================================
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Fixes: ERROR 42P17 - functions in index predicate must be IMMUTABLE
--  The messages_ttl_idx used now() which is volatile, not immutable.
-- ============================================================

-- Drop the broken index
DROP INDEX IF EXISTS public.messages_ttl_idx;

-- The TTL cleanup is handled by the app/cron instead of a partial index.
-- A simple created_at index is sufficient for cleanup queries.
CREATE INDEX IF NOT EXISTS messages_created_at_idx 
  ON public.messages(created_at DESC);

-- Now run the RLS fixes for messages/bookings/rides:

-- MESSAGES
ALTER TABLE public.messages DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE pol record;
BEGIN FOR pol IN SELECT policyname FROM pg_policies 
  WHERE schemaname='public' AND tablename='messages'
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.messages', pol.policyname);
  END LOOP; END $$;

CREATE POLICY "messages_insert_open" ON public.messages FOR INSERT WITH CHECK (true);
CREATE POLICY "messages_select_all"  ON public.messages FOR SELECT USING (true);
CREATE POLICY "messages_update_own"  ON public.messages FOR UPDATE USING (auth.uid() = receiver_id);

-- BOOKINGS
ALTER TABLE public.bookings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE pol record;
BEGIN FOR pol IN SELECT policyname FROM pg_policies 
  WHERE schemaname='public' AND tablename='bookings'
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.bookings', pol.policyname);
  END LOOP; END $$;

CREATE POLICY "bookings_insert_open" ON public.bookings FOR INSERT WITH CHECK (true);
CREATE POLICY "bookings_select_open" ON public.bookings FOR SELECT USING (true);
CREATE POLICY "bookings_update_open" ON public.bookings FOR UPDATE USING (true);

-- RIDES
ALTER TABLE public.rides DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.rides ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE pol record;
BEGIN FOR pol IN SELECT policyname FROM pg_policies 
  WHERE schemaname='public' AND tablename='rides'
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.rides', pol.policyname);
  END LOOP; END $$;

CREATE POLICY "rides_select_all"  ON public.rides FOR SELECT USING (true);
CREATE POLICY "rides_insert_open" ON public.rides FOR INSERT WITH CHECK (true);
CREATE POLICY "rides_update_open" ON public.rides FOR UPDATE USING (true);
CREATE POLICY "rides_delete_open" ON public.rides FOR DELETE USING (true);

SELECT 'All RLS policies fixed successfully' AS status;
