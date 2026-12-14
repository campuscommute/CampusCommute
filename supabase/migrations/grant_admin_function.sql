-- ============================================================
--  MIGRATION: grant_admin_function
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Creates a security-definer function that promotes the current
--  user to admin — bypasses RLS so it works from the client.
--  Safety: only grants admin if the caller's phone matches the
--  ADMIN_PHONE list hardcoded here.
-- ============================================================

create or replace function public.promote_self_to_admin()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone   text;
  v_cleaned text;
begin
  -- Get the caller's phone from their profile
  select phone into v_phone
  from public.profiles
  where id = auth.uid()
     or auth_id = auth.uid()
  limit 1;

  if v_phone is null then
    raise exception 'Profile not found for current session.';
  end if;

  -- Strip all non-digit characters for comparison
  v_cleaned := regexp_replace(v_phone, '[^0-9]', '', 'g');

  -- Only allow known admin phones (edit this list as needed)
  if v_cleaned not in ('9220612315') then
    raise exception 'This account is not authorised for admin access.';
  end if;

  -- Grant admin role
  update public.profiles
  set role = 'admin'
  where (id = auth.uid() or auth_id = auth.uid());

  return true;
end;
$$;

-- Grant execute permission to authenticated users
grant execute on function public.promote_self_to_admin() to authenticated, anon;

-- ── Verify ────────────────────────────────────────────────────────────────────
-- select public.promote_self_to_admin();
-- select id, phone, role from public.profiles where role = 'admin';
