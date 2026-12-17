-- ============================================================
--  FINAL COMPREHENSIVE RLS FIX
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--  Fixes: My Rides empty, messages not sending, bookings failing
-- ============================================================

-- ── 1. MESSAGES — open insert, fix select ────────────────────────────────────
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

-- ── 2. BOOKINGS — open insert, fix select ────────────────────────────────────
ALTER TABLE public.bookings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE pol record;
BEGIN FOR pol IN SELECT policyname FROM pg_policies 
  WHERE schemaname='public' AND tablename='bookings'
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.bookings', pol.policyname);
  END LOOP; END $$;

CREATE POLICY "bookings_insert_open"   ON public.bookings FOR INSERT WITH CHECK (true);
CREATE POLICY "bookings_select_open"   ON public.bookings FOR SELECT USING (true);
CREATE POLICY "bookings_update_open"   ON public.bookings FOR UPDATE USING (true);
CREATE POLICY "bookings_admin_all"     ON public.bookings FOR ALL
  USING (coalesce(auth.jwt()->'app_metadata'->>'role','') = 'admin');

-- ── 3. RIDES — open insert, fix select ───────────────────────────────────────
ALTER TABLE public.rides DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.rides ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE pol record;
BEGIN FOR pol IN SELECT policyname FROM pg_policies 
  WHERE schemaname='public' AND tablename='rides'
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.rides', pol.policyname);
  END LOOP; END $$;

CREATE POLICY "rides_select_all"   ON public.rides FOR SELECT USING (true);
CREATE POLICY "rides_insert_open"  ON public.rides FOR INSERT WITH CHECK (true);
CREATE POLICY "rides_update_open"  ON public.rides FOR UPDATE USING (true);
CREATE POLICY "rides_delete_open"  ON public.rides FOR DELETE USING (true);
CREATE POLICY "rides_admin_all"    ON public.rides FOR ALL
  USING (coalesce(auth.jwt()->'app_metadata'->>'role','') = 'admin');

-- ── 4. PROFILES — keep existing but ensure readable ──────────────────────────
-- (profiles already have select_all policy, keep it)

-- ── 5. Verify ────────────────────────────────────────────────────────────────
SELECT tablename, policyname, cmd FROM pg_policies
WHERE schemaname = 'public' 
  AND tablename IN ('messages','bookings','rides')
ORDER BY tablename, cmd;
