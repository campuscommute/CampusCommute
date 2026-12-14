-- ============================================================
--  MIGRATION: grant_admin_function
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Creates a security-definer function that promotes the current
--  user to admin — bypasses RLS so it always works from the client.
--  Safety: only grants admin if the caller's profile ID or phone
--  matches the allowed list hardcoded here.
-- ============================================================

create or replace function public.promote_self_to_admin()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile_id  uuid;
  v_phone       text;
  v_cleaned     text;
begin
  -- Get the caller's profile row
  select id, phone
  into v_profile_id, v_phone
  from public.profiles
  where id = auth.uid()
     or auth_id = auth.uid()
  limit 1;

  if v_profile_id is null then
    raise exception 'Profile not found for current session.';
  end if;

  -- Strip all non-digit characters from phone for comparison
  v_cleaned := coalesce(regexp_replace(v_phone, '[^0-9]', '', 'g'), '');

  -- Allow by phone OR by known profile UUID
  -- Edit this list to add more admins
  if v_cleaned not in ('9220612315')
    and v_profile_id::text not in ('3b8f0ffc-f7a5-4ea8-aa6f-e306a4423376')
  then
    raise exception 'This account (id: %, phone: %) is not authorised for admin access.', v_profile_id, v_phone;
  end if;

  -- Grant admin role
  update public.profiles
  set role = 'admin'
  where id = v_profile_id;

  return true;
end;
$$;

-- Grant execute permission to all sessions (including anon)
grant execute on function public.promote_self_to_admin() to authenticated, anon;

-- ── Also run this to set admin directly by ID (most reliable) ─────────────────
-- UPDATE public.profiles SET role = 'admin'
-- WHERE id = '3b8f0ffc-f7a5-4ea8-aa6f-e306a4423376';
