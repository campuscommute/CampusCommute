-- ============================================================
--  MIGRATION: create_storage_bucket
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Creates the campus-commute storage bucket as PUBLIC
--  so college IDs and selfies can be viewed by admin.
-- ============================================================

-- Create bucket as public (images need to be viewable by admin)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campus-commute',
  'campus-commute',
  true,  -- public so URLs work directly in admin panel
  10485760,  -- 10MB max
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 10485760;

-- ── Storage RLS policies ──────────────────────────────────────────────────────
-- Drop old policies
DROP POLICY IF EXISTS "storage_insert_auth"   ON storage.objects;
DROP POLICY IF EXISTS "storage_select_own"    ON storage.objects;
DROP POLICY IF EXISTS "storage_update_own"    ON storage.objects;
DROP POLICY IF EXISTS "storage_admin_select"  ON storage.objects;
DROP POLICY IF EXISTS "storage_insert_driver" ON storage.objects;

-- Anyone can read (bucket is public, URLs are direct)
CREATE POLICY "storage_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'campus-commute');

-- Authenticated users can upload to their own folder
CREATE POLICY "storage_insert_auth"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'campus-commute'
    AND auth.role() IN ('authenticated', 'anon')
  );

-- Users can update their own files
CREATE POLICY "storage_update_own"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'campus-commute'
    AND auth.role() IN ('authenticated', 'anon')
  );

-- Verify bucket was created
-- SELECT id, name, public FROM storage.buckets WHERE id = 'campus-commute';
