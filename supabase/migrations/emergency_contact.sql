-- ============================================================
--  MIGRATION: emergency_contact
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================

-- The profiles table already has emergency_contact JSONB column.
-- This migration ensures it exists and has the right structure.

ALTER TABLE public.profiles
  ALTER COLUMN emergency_contact SET DEFAULT '{"name":"","phone":""}'::jsonb;

-- Update any nulls to empty object
UPDATE public.profiles
SET emergency_contact = '{"name":"","phone":""}'::jsonb
WHERE emergency_contact IS NULL;
