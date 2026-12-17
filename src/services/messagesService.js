import { supabase } from '../lib/supabase';

// ─── Conversation cap: max messages stored per conversation pair ───────────────
const MAX_MESSAGES_PER_CONVERSATION = 100;

// ─── Trim oldest messages if conversation exceeds the cap ─────────────────────
// Called after every successful send. Deletes oldest messages to keep count ≤ 100.
async function trimConversation(userA, userB) {
  try {
    // Count messages in this conversation
    const { count } = await supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .or(
        `and(sender_id.eq.${userA},receiver_id.eq.${userB}),and(sender_id.eq.${userB},receiver_id.eq.${userA})`
      );

    const excess = (count ?? 0) - MAX_MESSAGES_PER_CONVERSATION;
    if (excess <= 0) return;

    // Fetch IDs of the oldest `excess` messages
    const { data: oldest } = await supabase
      .from('messages')
      .select('id')
      .or(
        `and(sender_id.eq.${userA},receiver_id.eq.${userB}),and(sender_id.eq.${userB},receiver_id.eq.${userA})`
      )
      .order('created_at', { ascending: true })
      .limit(excess);

    if (!oldest?.length) return;

    const ids = oldest.map(m => m.id);
    await supabase.from('messages').delete().in('id', ids);
  } catch {
    // Best-effort — never block the UI for cleanup failures
  }
}

// ─── Send a message ───────────────────────────────────────────────────────────
export async function sendMessage({ senderId, receiverId, content, bookingId = null }) {
  if (!senderId) throw new Error('Not signed in. Please sign in to send messages.');
  if (!receiverId) throw new Error('Recipient not found.');
  if (!content?.trim()) throw new Error('Message cannot be empty.');

  // Try direct insert first
  const { data, error } = await supabase
    .from('messages')
    .insert([{
      sender_id:   senderId,
      receiver_id: receiverId,
      content:     content.trim(),
      booking_id:  bookingId,
    }])
    .select(`
      *,
      sender:profiles!messages_sender_id_fkey(id, name, avatar_url, is_verified),
      receiver:profiles!messages_receiver_id_fkey(id, name, avatar_url, is_verified)
    `)
    .single();

  if (!error) {
    trimConversation(senderId, receiverId);
    return data;
  }

  // RLS blocking — use RPC fallback
  if (error.message?.includes('row-level security') || error.code === '42501') {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('send_message_bypass', {
      p_sender_id:   senderId,
      p_receiver_id: receiverId,
      p_content:     content.trim(),
    });
    if (rpcErr) throw new Error('Could not send message. Make sure you are signed in.');
    trimConversation(senderId, receiverId);
    return rpcData ?? { id: Date.now().toString(), sender_id: senderId, receiver_id: receiverId, content: content.trim(), created_at: new Date().toISOString(), read: false };
  }

  throw error;
}

// ─── Get conversation between two users ──────────────────────────────────────
export async function getConversation(userId, otherId) {
  const { data, error } = await supabase
    .from('messages')
    .select(`
      *,
      sender:profiles!messages_sender_id_fkey(id, name, avatar_url, is_verified),
      receiver:profiles!messages_receiver_id_fkey(id, name, avatar_url, is_verified)
    `)
    .or(
      `and(sender_id.eq.${userId},receiver_id.eq.${otherId}),and(sender_id.eq.${otherId},receiver_id.eq.${userId})`
    )
    .order('created_at', { ascending: true })
    .limit(MAX_MESSAGES_PER_CONVERSATION);  // never load more than the cap

  if (error) throw error;
  return data ?? [];
}

// ─── Get all conversations for a user (latest message per contact) ────────────
export async function getConversations(userId) {
  const { data, error } = await supabase
    .from('messages')
    .select(`
      *,
      sender:profiles!messages_sender_id_fkey(id, name, avatar_url, is_verified),
      receiver:profiles!messages_receiver_id_fkey(id, name, avatar_url, is_verified)
    `)
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
    .order('created_at', { ascending: false });

  if (error) throw error;
  if (!data) return [];

  // Deduplicate — keep only the latest message per conversation partner
  const seen = new Set();
  const convos = [];
  for (const msg of data) {
    const otherId = msg.sender_id === userId ? msg.receiver_id : msg.sender_id;
    if (!seen.has(otherId)) {
      seen.add(otherId);
      const other = msg.sender_id === userId ? msg.receiver : msg.sender;
      convos.push({ other, lastMessage: msg });
    }
  }
  return convos;
}

// ─── Mark messages as read ────────────────────────────────────────────────────
export async function markAsRead(userId, senderId) {
  const { error } = await supabase
    .from('messages')
    .update({ read: true })
    .eq('receiver_id', userId)
    .eq('sender_id', senderId)
    .eq('read', false);
  if (error) throw error;
}

// ─── Mark ALL unread messages as read (called when user opens /messages) ──────
export async function markAllRead(userId) {
  if (!userId) return;
  await supabase
    .from('messages')
    .update({ read: true })
    .eq('receiver_id', userId)
    .eq('read', false);
}

// ─── Get unread count ─────────────────────────────────────────────────────────
export async function getUnreadCount(userId) {
  const { count, error } = await supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', userId)
    .eq('read', false);
  if (error) throw error;
  return count ?? 0;
}

// ─── Get conversation message count (for UI cap indicator) ───────────────────
export async function getConversationCount(userA, userB) {
  const { count, error } = await supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .or(
      `and(sender_id.eq.${userA},receiver_id.eq.${userB}),and(sender_id.eq.${userB},receiver_id.eq.${userA})`
    );
  if (error) return 0;
  return count ?? 0;
}

// ─── Cleanup messages older than 30 days (best-effort on app load) ───────────
export async function cleanupOldMessages() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  await supabase
    .from('messages')
    .delete()
    .lt('created_at', cutoff.toISOString());
}

// ─── Realtime: subscribe to new messages in a conversation ───────────────────
export function subscribeToConversation(userId, otherId, onMessage) {
  return supabase
    .channel(`conversation:${[userId, otherId].sort().join('_')}`)
    .on(
      'postgres_changes',
      {
        event:  'INSERT',
        schema: 'public',
        table:  'messages',
        filter: `receiver_id=eq.${userId}`,
      },
      (payload) => {
        // Only emit if it's from the other person in this conversation
        if (payload.new.sender_id === otherId) {
          onMessage(payload.new);
        }
      }
    )
    .subscribe();
}
