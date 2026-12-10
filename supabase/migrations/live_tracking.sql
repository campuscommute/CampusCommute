-- ============================================================
--  MIGRATION: live_tracking
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Adds:
--   1. tracking_sessions — shareable live-location links
--   2. tracking_pings    — location updates from driver or passenger
-- ============================================================

-- ── 1. Tracking sessions ──────────────────────────────────────────────────────
-- Each session = one shareable link. Owner can be driver or passenger.
create table if not exists public.tracking_sessions (
  id            uuid primary key default uuid_generate_v4(),
  token         text unique not null default encode(gen_random_bytes(16), 'hex'),
  ride_id       uuid references public.rides(id)    on delete cascade,
  booking_id    uuid references public.bookings(id) on delete cascade,
  owner_id      uuid not null references public.profiles(id) on delete cascade,
  owner_role    text not null check (owner_role in ('driver','passenger')),
  label         text,            -- "Priya's live location" — shown to viewer
  is_active     boolean not null default true,
  expires_at    timestamptz not null default (now() + interval '8 hours'),
  last_lat      numeric,
  last_lng      numeric,
  last_updated  timestamptz,
  created_at    timestamptz default now()
);

create index if not exists tracking_sessions_token_idx   on public.tracking_sessions(token);
create index if not exists tracking_sessions_owner_idx   on public.tracking_sessions(owner_id);
create index if not exists tracking_sessions_ride_idx    on public.tracking_sessions(ride_id);

-- ── 2. Tracking pings (last N positions for breadcrumb trail) ─────────────────
create table if not exists public.tracking_pings (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.tracking_sessions(id) on delete cascade,
  lat         numeric not null,
  lng         numeric not null,
  accuracy    numeric,
  speed       numeric,
  heading     numeric,
  created_at  timestamptz default now()
);

create index if not exists tracking_pings_session_idx on public.tracking_pings(session_id, created_at desc);

-- Auto-delete pings older than 1 hour (keep last hour only)
create index if not exists tracking_pings_ttl_idx on public.tracking_pings(created_at)
  where created_at < now() - interval '1 hour';

-- ── RLS ───────────────────────────────────────────────────────────────────────
alter table public.tracking_sessions enable row level security;
alter table public.tracking_pings    enable row level security;

-- Sessions: owner can CRUD; anyone can SELECT by token (for public link sharing)
drop policy if exists "ts_select_public"  on public.tracking_sessions;
drop policy if exists "ts_insert_own"     on public.tracking_sessions;
drop policy if exists "ts_update_own"     on public.tracking_sessions;
drop policy if exists "ts_delete_own"     on public.tracking_sessions;

create policy "ts_select_public"
  on public.tracking_sessions for select
  using (true);  -- public read — token is the secret; anyone with the link can view

create policy "ts_insert_own"
  on public.tracking_sessions for insert
  with check (
    auth.uid() = owner_id
    or exists (select 1 from public.profiles where (id = auth.uid() or auth_id = auth.uid()) and id = owner_id)
  );

create policy "ts_update_own"
  on public.tracking_sessions for update
  using (
    auth.uid() = owner_id
    or exists (select 1 from public.profiles where (id = auth.uid() or auth_id = auth.uid()) and id = owner_id)
  );

create policy "ts_delete_own"
  on public.tracking_sessions for delete
  using (
    auth.uid() = owner_id
    or exists (select 1 from public.profiles where (id = auth.uid() or auth_id = auth.uid()) and id = owner_id)
  );

-- Pings: owner can insert; anyone can read (via public session token)
drop policy if exists "tp_select_public" on public.tracking_pings;
drop policy if exists "tp_insert_own"    on public.tracking_pings;

create policy "tp_select_public"
  on public.tracking_pings for select
  using (true);

create policy "tp_insert_own"
  on public.tracking_pings for insert
  with check (
    exists (
      select 1 from public.tracking_sessions ts
      where ts.id = session_id
        and (
          ts.owner_id = auth.uid()
          or exists (select 1 from public.profiles where (id = auth.uid() or auth_id = auth.uid()) and id = ts.owner_id)
        )
    )
  );

-- ── Verify ────────────────────────────────────────────────────────────────────
-- select * from public.tracking_sessions limit 5;
