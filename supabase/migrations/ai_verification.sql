-- ============================================================
--  MIGRATION: ai_verification
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Adds:
--   1. AI check columns to profiles
--   2. Women-only booking DB trigger (enforces gender at DB level)
--   3. Women-only ride insert DB trigger (enforces driver gender at DB level)
-- ============================================================

-- ── 1. AI verification columns on profiles ────────────────────────────────────
alter table public.profiles
  add column if not exists ai_face_detected      boolean,
  add column if not exists ai_is_real_face       boolean,
  add column if not exists ai_is_ai_generated    boolean,
  add column if not exists ai_face_confidence    numeric(5,4),
  add column if not exists ai_check_status       text default 'unchecked'
    check (ai_check_status in ('unchecked','passed','suspicious','failed')),
  add column if not exists ai_check_detail       text,
  add column if not exists ai_checked_at         timestamptz;

-- ── 2. Function: enforce women-only ride can only be posted by female driver ──
create or replace function public.enforce_women_only_ride_gender()
returns trigger language plpgsql security definer as $$
declare
  v_gender text;
begin
  if NEW.preference = 'women-only' then
    select gender into v_gender from public.profiles where id = NEW.driver_id;
    if v_gender is distinct from 'female' then
      raise exception 'Only female drivers can post women-only rides.';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists enforce_women_only_ride_gender_trigger on public.rides;
create trigger enforce_women_only_ride_gender_trigger
  before insert or update on public.rides
  for each row execute function public.enforce_women_only_ride_gender();

-- ── 3. Function: enforce only female passengers can book women-only rides ─────
create or replace function public.enforce_women_only_booking_gender()
returns trigger language plpgsql security definer as $$
declare
  v_preference text;
  v_gender     text;
begin
  select preference into v_preference from public.rides where id = NEW.ride_id;
  if v_preference = 'women-only' then
    select gender into v_gender from public.profiles where id = NEW.passenger_id;
    if v_gender is distinct from 'female' then
      raise exception 'This is a women-only ride. Only female passengers can book.';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists enforce_women_only_booking_gender_trigger on public.bookings;
create trigger enforce_women_only_booking_gender_trigger
  before insert on public.bookings
  for each row execute function public.enforce_women_only_booking_gender();

-- ── Verify ────────────────────────────────────────────────────────────────────
-- select column_name from information_schema.columns where table_name = 'profiles' and column_name like 'ai_%';
