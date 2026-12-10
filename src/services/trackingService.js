import { supabase } from '../lib/supabase';

// ─── Create a shareable tracking session ─────────────────────────────────────
export async function createTrackingSession({ ownerId, rideId, bookingId, ownerRole, label }) {
  const { data, error } = await supabase
    .from('tracking_sessions')
    .insert([{
      owner_id:   ownerId,
      ride_id:    rideId   ?? null,
      booking_id: bookingId ?? null,
      owner_role: ownerRole,
      label:      label ?? null,
      is_active:  true,
      expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(), // 8 h
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── Get session by token (public — no auth needed) ───────────────────────────
export async function getTrackingSession(token) {
  const { data, error } = await supabase
    .from('tracking_sessions')
    .select(`
      *,
      owner:profiles!tracking_sessions_owner_id_fkey(id, name, college, is_verified, avatar_url),
      ride:rides(id, from_label, to_label, time, date, vehicle_model, vehicle_plate,
        driver:profiles!rides_driver_id_fkey(id, name, is_verified, avatar_url))
    `)
    .eq('token', token)
    .single();
  if (error) throw error;
  return data;
}

// ─── Stop a tracking session ──────────────────────────────────────────────────
export async function stopTrackingSession(sessionId) {
  const { error } = await supabase
    .from('tracking_sessions')
    .update({ is_active: false })
    .eq('id', sessionId);
  if (error) throw error;
}

// ─── Push a location ping ─────────────────────────────────────────────────────
export async function pushTrackingPing(sessionId, { lat, lng, accuracy, speed, heading }) {
  // Update session's last known position AND insert a ping for breadcrumb
  await Promise.all([
    supabase
      .from('tracking_sessions')
      .update({ last_lat: lat, last_lng: lng, last_updated: new Date().toISOString() })
      .eq('id', sessionId),
    supabase
      .from('tracking_pings')
      .insert([{
        session_id: sessionId,
        lat,
        lng,
        accuracy:  accuracy  ?? null,
        speed:     speed     ?? null,
        heading:   heading   ?? null,
      }]),
  ]);
}

// ─── Get last N pings for breadcrumb trail ────────────────────────────────────
export async function getTrackingPings(sessionId, limit = 30) {
  const { data, error } = await supabase
    .from('tracking_pings')
    .select('id, lat, lng, accuracy, speed, heading, created_at')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).reverse(); // oldest first for drawing path
}

// ─── Realtime: subscribe to live location updates on a session ────────────────
export function subscribeToTracking(sessionId, onUpdate) {
  return supabase
    .channel(`tracking:${sessionId}`)
    .on(
      'postgres_changes',
      {
        event:  'UPDATE',
        schema: 'public',
        table:  'tracking_sessions',
        filter: `id=eq.${sessionId}`,
      },
      (payload) => {
        const { last_lat, last_lng, is_active, last_updated } = payload.new;
        onUpdate({ lat: last_lat, lng: last_lng, isActive: is_active, updatedAt: last_updated });
      }
    )
    .subscribe();
}

// ─── Realtime: subscribe to new pings (breadcrumb trail) ──────────────────────
export function subscribeToPings(sessionId, onPing) {
  return supabase
    .channel(`pings:${sessionId}`)
    .on(
      'postgres_changes',
      {
        event:  'INSERT',
        schema: 'public',
        table:  'tracking_pings',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => onPing(payload.new)
    )
    .subscribe();
}

// ─── Get my active tracking sessions ─────────────────────────────────────────
export async function getMyTrackingSessions(ownerId) {
  const { data, error } = await supabase
    .from('tracking_sessions')
    .select('*')
    .eq('owner_id', ownerId)
    .eq('is_active', true)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}
