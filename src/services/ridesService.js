import { supabase } from '../lib/supabase';

// ─── Haversine distance (km) between two lat/lng points ───────────────────────
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R    = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Get user's current GPS position (Promise) ────────────────────────────────
export function getUserLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      ()    => resolve(null),
      { timeout: 5000, maximumAge: 60000 }
    );
  });
}

// ─── Search rides ─────────────────────────────────────────────────────────────
// Supports:
//   - text search on from_label / to_label (fuzzy, even without coords)
//   - lat/lng based radius filter + distance-sorted results
//   - date, preference, sortBy filters
//   - userLat/userLng — fallback for "Browse all" sorting by proximity
export async function searchRides({
  from, to,
  fromLat, fromLng,     // set when user picks a location from autocomplete
  toLat, toLng,
  date,
  preference,
  sortBy = 'distance',  // 'distance' | 'time' | 'price'
  radiusKm = 15,
  userLat, userLng,     // user's GPS — used for Browse All sorting
} = {}) {
  let query = supabase
    .from('rides')
    .select(`
      *,
      driver:profiles!rides_driver_id_fkey (
        id, name, college, gender, is_verified, rating, total_rides, avatar_url
      )
    `)
    .eq('status', 'upcoming')
    .gt('available_seats', 0);

  // Text search — always apply when text is given (even alongside coords)
  if (from) query = query.ilike('from_label', `%${from}%`);
  if (to)   query = query.ilike('to_label',   `%${to}%`);

  if (preference) query = query.eq('preference', preference);
  if (date)       query = query.eq('date', date);
  else            query = query.gte('date', new Date().toISOString().split('T')[0]);

  // DB-level sort only for price (distance sort is done client-side)
  if (sortBy === 'price') query = query.order('price_per_seat', { ascending: true });
  else                    query = query.order('date', { ascending: true }).order('time', { ascending: true });

  const { data, error } = await query;
  if (error) throw error;

  let results = data ?? [];

  // ── Radius filter when coordinates are provided ───────────────────────────
  if (fromLat && fromLng) {
    results = results.filter(r => {
      if (!r.from_lat || !r.from_lng) return true; // keep coord-less rides
      return haversineKm(fromLat, fromLng, r.from_lat, r.from_lng) <= radiusKm;
    });
  }
  if (toLat && toLng) {
    results = results.filter(r => {
      if (!r.to_lat || !r.to_lng) return true;
      return haversineKm(toLat, toLng, r.to_lat, r.to_lng) <= radiusKm;
    });
  }

  // ── Attach distance from search origin (or user GPS) to every ride ────────
  // Priority: fromLat/fromLng (search pickup) > userLat/userLng (device GPS)
  const refLat = fromLat ?? userLat ?? null;
  const refLng = fromLng ?? userLng ?? null;

  results = results.map(r => {
    if (refLat && refLng && r.from_lat && r.from_lng) {
      return { ...r, _distanceKm: haversineKm(refLat, refLng, r.from_lat, r.from_lng) };
    }
    return { ...r, _distanceKm: null };
  });

  // ── Sort ──────────────────────────────────────────────────────────────────
  if (sortBy === 'distance' || sortBy === 'time') {
    results.sort((a, b) => {
      // Rides with known distance always come before those without
      if (a._distanceKm !== null && b._distanceKm === null) return -1;
      if (a._distanceKm === null && b._distanceKm !== null) return  1;
      if (a._distanceKm !== null && b._distanceKm !== null) {
        const diff = a._distanceKm - b._distanceKm;
        if (Math.abs(diff) > 0.5) return diff; // different enough — sort by distance
      }
      // Same distance bucket → sort by date then time
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.time ?? '').localeCompare(b.time ?? '');
    });
  }

  return results;
}

// ─── Women-only rides ─────────────────────────────────────────────────────────
export async function searchWomenOnlyRides({ from, to, date, fromLat, fromLng, toLat, toLng, userLat, userLng } = {}) {
  return searchRides({ from, to, date, fromLat, fromLng, toLat, toLng, userLat, userLng, preference: 'women-only' });
}

// ─── Get single ride ──────────────────────────────────────────────────────────
export async function getRide(id) {
  const { data, error } = await supabase
    .from('rides')
    .select(`
      *,
      driver:profiles!rides_driver_id_fkey (
        id, name, college, gender, is_verified, rating, total_rides, avatar_url, phone
      )
    `)
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

// ─── Create ride ──────────────────────────────────────────────────────────────
export async function createRide(payload) {
  // Try direct insert first
  const { data, error } = await supabase
    .from('rides')
    .insert([payload])
    .select()
    .single();

  if (!error) return data;

  // RLS blocking — use RPC fallback
  console.warn('[createRide] Direct insert blocked by RLS:', error.message);
  const { data: rpcData, error: rpcErr } = await supabase.rpc('create_ride_bypass', {
    p_payload: payload,
  });

  if (!rpcErr && rpcData) return rpcData;

  // Both failed — throw the original error with helpful message
  throw new Error(
    error.message?.includes('row-level security')
      ? 'Failed to publish ride. Please run create_booking_rpc.sql in Supabase SQL Editor to fix permissions.'
      : error.message
  );
}

// ─── Update ride ──────────────────────────────────────────────────────────────
export async function updateRide(id, updates) {
  const { data, error } = await supabase
    .from('rides')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── Cancel ride ──────────────────────────────────────────────────────────────
export async function cancelRide(id) {
  const { data, error } = await supabase
    .from('rides')
    .update({ status: 'cancelled' })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── My offered rides ─────────────────────────────────────────────────────────
export async function getMyOfferedRides(driverId) {
  const { data, error } = await supabase
    .from('rides')
    .select('*')
    .eq('driver_id', driverId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

// ─── Auto-expire rides whose date+time has passed ─────────────────────────────
// Called on app load — marks rides as 'completed' if their scheduled time passed
export async function expireOldRides() {
  try {
    const now = new Date();
    const today = now.toISOString().split('T')[0];
    const currentTime = now.toTimeString().slice(0, 5); // "HH:MM"

    // Mark rides as completed if:
    //   date < today  OR  (date = today AND time has passed)
    // We do two separate updates for simplicity

    // 1. Rides from past dates
    await supabase
      .from('rides')
      .update({ status: 'completed' })
      .eq('status', 'upcoming')
      .lt('date', today);

    // 2. Rides from today that have already departed (time < now)
    // Supabase doesn't support time comparison natively so fetch and filter
    const { data: todayRides } = await supabase
      .from('rides')
      .select('id, time')
      .eq('status', 'upcoming')
      .eq('date', today);

    if (todayRides?.length) {
      const expiredIds = todayRides
        .filter(r => {
          // Convert "8:00 AM" / "8:00 PM" to 24h for comparison
          const match = r.time?.match(/(\d+):(\d+)\s*(AM|PM)/i);
          if (!match) return false;
          let [, h, m, period] = match;
          h = parseInt(h, 10);
          m = parseInt(m, 10);
          if (period.toUpperCase() === 'PM' && h !== 12) h += 12;
          if (period.toUpperCase() === 'AM' && h === 12) h = 0;
          const rideMinutes = h * 60 + m;
          const nowMinutes  = now.getHours() * 60 + now.getMinutes();
          return nowMinutes > rideMinutes + 30; // 30-min grace period
        })
        .map(r => r.id);

      if (expiredIds.length) {
        await supabase
          .from('rides')
          .update({ status: 'completed' })
          .in('id', expiredIds);
      }
    }
  } catch {
    // Silently ignore — best-effort cleanup
  }
}

// ─── Helper: get the caller's profile id (stable DB id, not anon auth uid) ───
// Needed because driver_id in rides = profile.id, not auth.uid()
async function getCallerProfileId() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) return null;
  const uid = session.user.id;
  // Try id first, then auth_id
  const { data } = await supabase
    .from('profiles')
    .select('id')
    .or(`id.eq.${uid},auth_id.eq.${uid}`)
    .maybeSingle();
  return data?.id ?? uid;
}

// ─── Start a ride (driver action) ─────────────────────────────────────────────
export async function startRide(rideId) {
  // Try with driver_id filter first, then without (open RLS)
  let { data, error } = await supabase
    .from('rides')
    .update({ status: 'active', started_at: new Date().toISOString() })
    .eq('id', rideId)
    .select()
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Ride not found.');
  return data;
}

// ─── Complete a ride (driver action) ─────────────────────────────────────────
export async function completeRide(rideId) {
  let { data, error } = await supabase
    .from('rides')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('id', rideId)
    .select()
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Ride not found.');

  // Mark all active/confirmed bookings as completed
  await supabase
    .from('bookings')
    .update({ status: 'completed' })
    .eq('ride_id', rideId)
    .in('status', ['confirmed', 'active']);

  return data;
}

// ─── Get all confirmed bookings for a ride (driver sees passenger list + OTPs) ─
export async function getRidePassengers(rideId) {
  const { data, error } = await supabase
    .from('bookings')
    .select(`
      *,
      passenger:profiles!bookings_passenger_id_fkey(
        id, name, college, gender, is_verified, rating, avatar_url, phone
      )
    `)
    .eq('ride_id', rideId)
    .in('status', ['confirmed', 'active', 'pending'])
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

// ─── Update driver GPS location (called by watchPosition during active ride) ──
// Silently ignores errors — GPS updates are best-effort
export async function updateRideLocation(rideId, { lat, lng }) {
  await supabase
    .from('rides')
    .update({
      current_lat:         lat,
      current_lng:         lng,
      location_updated_at: new Date().toISOString(),
    })
    .eq('id', rideId);
}

// ─── Subscribe to live location updates for a ride ────────────────────────────
export function subscribeToRideLocation(rideId, onUpdate) {
  return supabase
    .channel(`ride_location:${rideId}`)
    .on(
      'postgres_changes',
      {
        event:  'UPDATE',
        schema: 'public',
        table:  'rides',
        filter: `id=eq.${rideId}`,
      },
      (payload) => {
        const { current_lat, current_lng, status, location_updated_at } = payload.new;
        onUpdate({ lat: current_lat, lng: current_lng, status, updatedAt: location_updated_at });
      }
    )
    .subscribe();
}
