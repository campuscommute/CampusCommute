import { supabase } from '../lib/supabase';

// ─── Helper: 4-digit OTP ──────────────────────────────────────────────────────
const makeOTP = () => String(Math.floor(1000 + Math.random() * 9000));

// ─── Request / book a seat ────────────────────────────────────────────────────
export async function requestBooking({ rideId, passengerId, seatsBooked = 1, offeredPrice }) {
  // Fetch ride
  const { data: ride, error: rideErr } = await supabase
    .from('rides')
    .select('price_per_seat, available_seats, preference, driver_id')
    .eq('id', rideId)
    .single();
  if (rideErr) throw rideErr;

  if (ride.available_seats < seatsBooked)
    throw new Error(`Only ${ride.available_seats} seat(s) available.`);
  if (ride.driver_id === passengerId)
    throw new Error('You cannot book your own ride.');

  const isCounterOffer = offeredPrice && offeredPrice !== ride.price_per_seat;
  const finalPrice     = offeredPrice ?? ride.price_per_seat;
  const otp            = isCounterOffer ? null : makeOTP();

  const bookingPayload = {
    ride_id:              rideId,
    passenger_id:         passengerId,
    seats_booked:         seatsBooked,
    total_amount:         finalPrice * seatsBooked,
    original_price:       ride.price_per_seat,
    offered_price:        isCounterOffer ? offeredPrice : null,
    counter_offer_status: isCounterOffer ? 'pending' : 'none',
    status:               isCounterOffer ? 'pending' : 'confirmed',
    otp:                  otp,
  };

  // Try direct insert first
  let booking = null;
  const { data: directBooking, error: directErr } = await supabase
    .from('bookings')
    .insert([bookingPayload])
    .select()
    .single();

  if (!directErr) {
    booking = directBooking;
  } else if (directErr.message?.includes('duplicate key') || directErr.code === '23505') {
    // A booking already exists for this ride+passenger
    // Try to fetch the existing one and return it (so user gets their OTP)
    const { data: existingBooking } = await supabase
      .from('bookings')
      .select('*')
      .eq('ride_id', rideId)
      .eq('passenger_id', passengerId)
      .maybeSingle();

    if (existingBooking) {
      if (existingBooking.status === 'cancelled') {
        // Was cancelled — update it to confirmed with new OTP
        const newOtp = makeOTP();
        const { data: updated } = await supabase
          .from('bookings')
          .update({ status: 'confirmed', otp: newOtp, otp_verified: false })
          .eq('id', existingBooking.id)
          .select().single();
        return { booking: updated ?? existingBooking, otp: newOtp };
      }
      // Active booking exists — return it so user sees their OTP
      return { booking: existingBooking, otp: existingBooking.otp };
    }
    // Can't read it (RLS) — tell user clearly
    throw new Error('You have already booked this ride. Go to My Rides to see your OTP.');
  } else {
    // RLS blocking — use SECURITY DEFINER RPC as fallback
    console.warn('[booking] Direct insert blocked by RLS, trying RPC:', directErr.message);
    const { data: rpcId, error: rpcErr } = await supabase.rpc('create_booking', {
      p_ride_id:      rideId,
      p_passenger_id: passengerId,
      p_seats:        seatsBooked,
      p_total_amount: finalPrice * seatsBooked,
      p_otp:          otp ?? '',
    });
    if (rpcErr) {
      throw new Error(
        rpcErr.message?.includes('function')
          ? 'Booking failed. Please run create_booking_rpc.sql in Supabase SQL Editor.'
          : rpcErr.message || 'Booking failed. Please try again.'
      );
    }
    const { data: fetchedBooking } = await supabase
      .from('bookings').select('*').eq('id', rpcId).single();
    booking = fetchedBooking;
  }

  if (!booking) throw new Error('Booking failed. Please try again.');

  // Reserve seats
  if (!isCounterOffer) {
    await supabase
      .from('rides')
      .update({ available_seats: ride.available_seats - seatsBooked })
      .eq('id', rideId);
  }

  return { booking, otp };
}
// ─── My bookings ──────────────────────────────────────────────────────────────
export async function getMyBookings(passengerId, status) {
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
    .eq('passenger_id', passengerId)
    .order('created_at', { ascending: false });

  if (status) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) throw error;
  return data;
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
