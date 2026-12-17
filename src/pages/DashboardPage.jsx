import { motion } from 'framer-motion';
import {
  ArrowRight, Calendar, Car, CheckCircle,
  Clock, GraduationCap, MapPin, Star, TrendingUp
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getMyBookings } from '../services/bookingsService';
import Avatar from '../components/ui/Avatar';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';

function StatCard({ label, value, icon, color = 'brand', delay = 0 }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, type: 'spring', stiffness: 300, damping: 24 }}
      className="bg-white rounded-2xl p-3 card-shadow border border-surface-50 flex flex-col items-center text-center gap-2"
    >
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
        color === 'brand' ? 'bg-brand-50' :
        color === 'green' ? 'bg-green-50' :
        color === 'amber' ? 'bg-amber-50' : 'bg-surface-50'
      }`}>
        <span className={`${
          color === 'brand' ? 'text-brand-600' :
          color === 'green' ? 'text-green-600' :
          color === 'amber' ? 'text-amber-600' : 'text-surface-500'
        }`}>{icon}</span>
      </div>
      <div>
        <p className="text-lg font-black text-surface-950 leading-tight">{value}</p>
        <p className="text-[11px] text-surface-400 font-medium leading-tight">{label}</p>
      </div>
    </motion.div>
  );
}

function UpcomingRideCard({ booking }) {
  const navigate = useNavigate();
  const ride   = booking.ride ?? booking;
  const driver = ride?.driver ?? booking.driver;
  const from   = ride?.from_label ?? ride?.from ?? '—';
  const to     = ride?.to_label   ?? ride?.to   ?? '—';
  const price  = booking.total_amount ?? ride?.price_per_seat ?? ride?.price ?? 0;
  const date   = ride?.date
    ? new Date(ride.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    : '—';

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2, type: 'spring', stiffness: 300, damping: 24 }}
      className="bg-gradient-to-br from-brand-600 to-brand-700 rounded-3xl p-5 text-white relative overflow-hidden"
    >
      {/* Decorative circles */}
      <div className="absolute top-0 right-0 w-40 h-40 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/2 pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-24 h-24 bg-white/5 rounded-full translate-y-1/2 -translate-x-1/2 pointer-events-none" />

      <div className="relative">
        {/* Top row: badge + date */}
        <div className="flex items-center justify-between mb-4">
          <Badge className="bg-white/20 text-white border-0 text-xs">Upcoming</Badge>
          <div className="flex items-center gap-1.5 text-white/80 text-xs font-medium">
            <Calendar size={12} />
            <span>{date}</span>
            {ride?.time && (
              <>
                <span className="text-white/40">·</span>
                <span>{ride.time}</span>
              </>
            )}
          </div>
        </div>

        {/* Route */}
        <div className="flex items-start gap-3 mb-4">
          {/* Dot-line-dot */}
          <div className="flex flex-col items-center pt-1 flex-shrink-0">
            <div className="w-2.5 h-2.5 rounded-full bg-green-400 border-2 border-white/40" />
            <div className="w-0.5 h-6 bg-white/30 my-1" />
            <div className="w-2.5 h-2.5 rounded-full bg-white/60 border-2 border-white/40" />
          </div>

          {/* Labels */}
          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div>
              <p className="text-white/60 text-[11px] font-medium uppercase tracking-wide">From</p>
              <p className="font-bold text-white text-sm leading-tight truncate">{from}</p>
            </div>
            <div>
              <p className="text-white/60 text-[11px] font-medium uppercase tracking-wide">To</p>
              <p className="font-bold text-white text-sm leading-tight truncate">{to}</p>
            </div>
          </div>

          {/* Price */}
          <div className="flex-shrink-0 text-right pl-2">
            <p className="text-2xl font-black text-white leading-none">₹{price}</p>
            <p className="text-white/60 text-xs mt-0.5">total</p>
          </div>
        </div>

        {/* Driver row */}
        <div className="flex items-center gap-2.5 pt-3 border-t border-white/15">
          <Avatar name={driver?.name} size="sm" verified={driver?.is_verified ?? driver?.verified} />
          <span className="text-white/80 text-sm font-medium flex-1 truncate min-w-0">
            {driver?.name ?? 'Driver'}
          </span>
          <Button
            size="xs"
            className="bg-white/20 hover:bg-white/30 text-white border-0 font-bold flex-shrink-0 backdrop-blur-sm"
            onClick={() => navigate('/my-rides')}
          >
            View →
          </Button>
        </div>
      </div>
    </motion.div>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();

  const [upcomingBooking, setUpcomingBooking] = useState(null);

  const hour     = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  useEffect(() => {
    if (!user) return;
    const profileId = profile?.id ?? user.id;
    getMyBookings(profileId, 'confirmed')
      .then(data => setUpcomingBooking(data?.[0] ?? null))
      .catch(() => {});
  }, [user, profile]);

  const displayName = profile?.name ?? 'there';
  const isVerified  = profile?.is_verified ?? false;
  const totalRides  = profile?.total_rides  ?? 0;
  const rating      = profile?.rating       ?? 0;
  const college     = profile?.college      ?? '';

  return (
    <div className="min-h-screen bg-surface-50 pb-28 sm:pb-8 overflow-x-hidden">
      {/* Top header */}
      <div className="bg-white border-b border-surface-100 pt-20 pb-4 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <Avatar name={displayName} src={profile?.avatar_url} size="md" verified={isVerified} />
            <div className="min-w-0">
              <p className="text-xs text-surface-400 font-medium">{greeting},</p>
              <p className="font-bold text-surface-900 truncate">{displayName.split(' ')[0]}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">

        {/* Quick actions */}
        <div className="grid grid-cols-2 gap-3">
          <motion.button
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }} whileHover={{ y: -2 }}
            onClick={() => navigate('/find-ride')}
            className="bg-brand-600 rounded-3xl p-4 text-left hover:bg-brand-700 transition-colors"
          >
            <MapPin size={22} className="text-white mb-3" />
            <p className="font-bold text-white text-sm">Find a Ride</p>
            <p className="text-white/60 text-xs mt-0.5">Search available rides</p>
          </motion.button>
          <motion.button
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }} whileHover={{ y: -2 }}
            onClick={() => navigate('/offer-ride')}
            className="bg-white rounded-3xl p-4 text-left card-shadow border border-surface-100 hover:border-brand-200 transition-colors"
          >
            <Car size={22} className="text-brand-600 mb-3" />
            <p className="font-bold text-surface-900 text-sm">Offer a Ride</p>
            <p className="text-surface-400 text-xs mt-0.5">Share your commute</p>
          </motion.button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3">
          <StatCard label="Total Rides" value={totalRides}                     icon={<TrendingUp size={18} />} color="brand" delay={0.10} />
          <StatCard label="Rating"      value={rating ? `${rating}★` : '—'}    icon={<Star size={18} />}      color="amber" delay={0.15} />
          <StatCard label="Verified"    value={isVerified ? '✓' : '✗'}         icon={<CheckCircle size={18} />} color="green" delay={0.20} />
        </div>

        {/* Verification banner */}
        <motion.div
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.22 }}
          className={`flex items-center gap-3 rounded-2xl px-4 py-3 cursor-pointer transition-colors ${
            isVerified
              ? 'bg-green-50 border border-green-100 hover:bg-green-100'
              : 'bg-brand-50 border border-brand-100 hover:bg-brand-100'
          }`}
          onClick={() => navigate('/verification')}
        >
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isVerified ? 'bg-green-100' : 'bg-brand-100'}`}>
            <GraduationCap size={18} className={isVerified ? 'text-green-600' : 'text-brand-600'} />
          </div>
          <div className="flex-1">
            {isVerified ? (
              <>
                <p className="font-bold text-green-800 text-sm">Verified Student</p>
                <p className="text-green-600 text-xs">{college}</p>
              </>
            ) : (
              <>
                <p className="font-bold text-brand-800 text-sm">Get Verified</p>
                <p className="text-brand-600 text-xs">Unlock all features → tap to verify</p>
              </>
            )}
          </div>
          <ArrowRight size={16} className={isVerified ? 'text-green-400' : 'text-brand-400'} />
        </motion.div>

        {/* Upcoming ride */}
        {upcomingBooking && (
          <div>
            <h2 className="font-bold text-surface-900 mb-3 flex items-center gap-2">
              <Clock size={16} className="text-brand-500" />
              Upcoming Ride
            </h2>
            <UpcomingRideCard booking={upcomingBooking} />
          </div>
        )}

        {/* Quick links */}
        <motion.div
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="grid grid-cols-2 gap-3"
        >
          <button
            onClick={() => navigate('/my-rides')}
            className="bg-white rounded-2xl p-4 card-shadow border border-surface-50 text-left hover:border-brand-100 transition-colors"
          >
            <p className="font-bold text-surface-900 text-sm">My Rides</p>
            <p className="text-surface-400 text-xs mt-0.5">View all your trips</p>
          </button>
          <button
            onClick={() => navigate('/messages')}
            className="bg-white rounded-2xl p-4 card-shadow border border-surface-50 text-left hover:border-brand-100 transition-colors"
          >
            <p className="font-bold text-surface-900 text-sm">Messages</p>
            <p className="text-surface-400 text-xs mt-0.5">Chat with drivers</p>
          </button>
        </motion.div>
      </div>
    </div>
  );
}
