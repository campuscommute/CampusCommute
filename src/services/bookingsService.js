import { supabase } from '../lib/supabase';

// ─── Helper: 4-digit OTP ──────────────────────────────────────────────────────
const makeOTP = () => String(Math.floor(1000 + Math.random() * 9000));

// ─── Request / book a seat ────────────────────────────────────────────────────
export async function requestBooking({ rideId, passengerId, seatsBooked = 1, offeredPrice }) {
  if (!passengerId) throw new Error('Not signed in. Please sign in to book a ride.');

  const otp = makeOTP();

  // Use the book_ride SECURITY DEFINER RPC — bypasses all RLS
  // Handles: duplicate deletion, seat decrement, OTP generation
  const { data, error } = await supabase.rpc('book_ride', {
    p_ride_id:      rideId,
    p_passenger_id: passengerId,
    p_seats:        seatsBooked,
    p_otp:          otp,
  });

  if (error) {
    // If RPC not deployed yet, fall back to direct insert
    if (error.message?.includes('function') || error.code === '42883') {
      return requestBookingDirect({ rideId, passengerId, seatsBooked, offeredPrice });
    }
    throw new Error(error.message || 'Booking failed. Please try again.');
  }

  const booking = typeof data === 'string' ? JSON.parse(data) : data;
  return { booking, otp: booking?.otp ?? otp };
}

// ─── Fallback: direct insert (used when RPC not deployed) ────────────────────
async function requestBookingDirect({ rideId, passengerId, seatsBooked, offeredPrice }) {
  const { data: ride, error: rideErr } = await supabase
    .from('rides')
    .select('price_per_seat, available_seats, preference, driver_id')
    .eq('id', rideId).single();
  if (rideErr) throw rideErr;
  if (ride.available_seats < seatsBooked) throw new Error(`Only ${ride.available_seats} seat(s) available.`);
  if (ride.driver_id === passengerId) throw new Error('You cannot book your own ride.');

  const otp = makeOTP();
  const { data: booking, error } = await supabase
    .from('bookings')
    .insert([{
      ride_id: rideId, passenger_id: passengerId, seats_booked: seatsBooked,
      total_amount: ride.price_per_seat * seatsBooked, original_price: ride.price_per_seat,
      counter_offer_status: 'none', status: 'confirmed', otp,
    }])
    .select().single();

  if (error) throw new Error(error.message || 'Booking failed');

  await supabase.from('rides')
    .update({ available_seats: ride.available_seats - seatsBooked })
    .eq('id', rideId);

  return { booking, otp };
}
// ─── My bookings ──────────────────────────────────────────────────────────────
export async function getMyBookings(passengerId, status) {
  // Get session uid to also search by auth_id
  const { data: { session } } = await supabase.auth.getSession();
  const authUid = session?.user?.id;

  // Build OR filter to find bookings by any matching ID
  let filter = `passenger_id.eq.${passengerId}`;
  if (authUid && authUid !== passengerId) {
    filter += `,passenger_id.eq.${authUid}`;
  }

  let query = supabase
    .from('bookings')
    .select(`
      *,
      ride:rides (
        *,
        driver:profiles!rides_driver_id_fkey (
          id, name, college, is_verified, rating, avatar_url, gender
        )
      )
    `)
    .or(filter)
    .order('created_at', { ascending: false });

  if (status) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

// ─── Get single booking ───────────────────────────────────────────────────────
export async function getBooking(id) {
  const { data, error } = await supabase
    .from('bookings')
    .select(`*, ride:rides(*, driver:profiles!rides_driver_id_fkey(*))`)
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

// ─── Verify OTP ───────────────────────────────────────────────────────────────
export async function verifyOTP(bookingId, enteredOtp) {
  const { data: booking, error } = await supabase
    .from('bookings')
    .select('otp, status')
    .eq('id', bookingId)
    .single();
  if (error) throw error;
  if (booking.otp !== String(enteredOtp)) throw new Error('Incorrect OTP.');
  if (booking.status !== 'confirmed') throw new Error('Booking is not in confirmed state.');

  const { data, error: updateErr } = await supabase
    .from('bookings')
    .update({ status: 'active', otp_verified: true, otp_verified_at: new Date().toISOString() })
    .eq('id', bookingId)
    .select()
    .single();
  if (updateErr) throw updateErr;
  return data;
}

// ─── Cancel booking ───────────────────────────────────────────────────────────
export async function cancelBooking(bookingId, reason = '') {
  const { data, error } = await supabase
    .from('bookings')
    .update({
      status:              'cancelled',
      cancelled_by:        'passenger',
      cancelled_at:        new Date().toISOString(),
      cancellation_reason: reason,
    })
    .eq('id', bookingId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── Respond to counter offer (driver) ───────────────────────────────────────
export async function respondCounterOffer(bookingId, action) {
  const otp = action === 'accept' ? makeOTP() : null;
  const { data, error } = await supabase
    .from('bookings')
    .update({
      counter_offer_status: action === 'accept' ? 'accepted' : 'rejected',
      status:               action === 'accept' ? 'confirmed' : 'cancelled',
      otp:                  otp,
    })
    .eq('id', bookingId)
    .select()
    .single();
  if (error) throw error;
  return { booking: data, otp };
}

// ─── Rate a ride ──────────────────────────────────────────────────────────────
export async function rateBooking(bookingId, { score, comment }) {
  const { data, error } = await supabase
    .from('bookings')
    .update({ passenger_rating: score, passenger_comment: comment, rated_at: new Date().toISOString() })
    .eq('id', bookingId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── Driver verifies passenger OTP → marks booking active ────────────────────
export async function driverVerifyOTP(bookingId, enteredOtp) {
  const { data: booking, error } = await supabase
    .from('bookings')
    .select('otp, status')
    .eq('id', bookingId)
    .single();
  if (error) throw error;
  if (booking.otp !== String(enteredOtp)) throw new Error('Incorrect OTP. Ask the passenger for their code.');
  if (booking.status !== 'confirmed') throw new Error('Booking is not in confirmed state.');

  const { data, error: updateErr } = await supabase
    .from('bookings')
    .update({ status: 'active', otp_verified: true, otp_verified_at: new Date().toISOString() })
    .eq('id', bookingId)
    .select()
    .single();
  if (updateErr) throw updateErr;
  return data;
}

// ─── Get my offered rides with their booking counts ────────────────────────────
export async function getMyOfferedRides(driverId) {
  const { data, error } = await supabase
    .from('rides')
    .select(`
      *,
      bookings:bookings(
        id, status, otp, otp_verified, seats_booked, total_amount,
        passenger:profiles!bookings_passenger_id_fkey(
          id, name, college, gender, is_verified, rating, avatar_url, phone
        )
      )
    `)
    .eq('driver_id', driverId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}
