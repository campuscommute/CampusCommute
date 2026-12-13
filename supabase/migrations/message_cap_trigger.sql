-- ============================================================
--  MIGRATION: message_cap_trigger
--  Run in: Supabase Dashboard → SQL Editor → New Query → Run
--
--  Adds a PostgreSQL trigger that automatically deletes the oldest
--  message(s) whenever a conversation between two users exceeds
--  100 messages. This is a server-side safety net — the frontend
--  also trims optimistically for instant feedback.
-- ============================================================

-- ── Function: enforce 100-message cap per conversation pair ──────────────────
create or replace function public.trim_conversation_to_cap()
returns trigger language plpgsql as $$
declare
  v_count  int;
  v_excess int;
begin
  -- Count messages in this exact conversation (both directions)
  select count(*) into v_count
  from public.messages
  where (sender_id   = NEW.sender_id   and receiver_id = NEW.receiver_id)
     or (sender_id   = NEW.receiver_id and receiver_id = NEW.sender_id);

  v_excess := v_count - 100;

  if v_excess > 0 then
    -- Delete the oldest v_excess messages in this conversation
    delete from public.messages
    where id in (
      select id from public.messages
      where (sender_id   = NEW.sender_id   and receiver_id = NEW.receiver_id)
         or (sender_id   = NEW.receiver_id and receiver_id = NEW.sender_id)
      order by created_at asc
      limit v_excess
    );
  end if;

  return NEW;
end;
$$;

-- ── Trigger: fires after each new message insert ──────────────────────────────
drop trigger if exists enforce_message_cap on public.messages;
create trigger enforce_message_cap
  after insert on public.messages
  for each row
  execute function public.trim_conversation_to_cap();

-- ── Verify: check current conversation sizes ─────────────────────────────────
-- select
--   least(sender_id::text, receiver_id::text)   as user_a,
--   greatest(sender_id::text, receiver_id::text) as user_b,
--   count(*) as message_count
-- from public.messages
-- group by user_a, user_b
-- order by message_count desc
-- limit 10;
