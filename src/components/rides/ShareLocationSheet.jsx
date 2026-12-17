import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle, Copy, ExternalLink, MessageCircle,
  Phone, Share2, Shield, Users, WifiOff, X
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  createTrackingSession, stopTrackingSession,
  pushTrackingPing, getMyTrackingSessions
} from '../../services/trackingService';
import { useAuth } from '../../context/AuthContext';
import Button from '../ui/Button';
import { useToast } from '../ui/Toast';

// ─── Share option button ──────────────────────────────────────────────────────
function ShareOption({ icon, label, sublabel, onClick, color = 'bg-surface-100' }) {
  return (
    <motion.button
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
      onClick={onClick}
      className={`flex items-center gap-3 w-full px-4 py-3 rounded-2xl ${color} transition-colors text-left`}
    >
      <div className="w-10 h-10 rounded-xl bg-white/80 flex items-center justify-center flex-shrink-0 shadow-sm">
        {icon}
      </div>
      <div>
        <p className="font-semibold text-surface-900 text-sm">{label}</p>
        {sublabel && <p className="text-xs text-surface-500 mt-0.5">{sublabel}</p>}
      </div>
    </motion.button>
  );
}

// ─── Main sheet ───────────────────────────────────────────────────────────────
export default function ShareLocationSheet({ open, onClose, rideId, bookingId, ownerRole }) {
  const toast = useToast();
  const { user, profile } = useAuth();

  const [session,     setSession]     = useState(null);  // active tracking session
  const [tracking,    setTracking]    = useState(false); // GPS watch active
  const [loading,     setLoading]     = useState(false);
  const [copied,      setCopied]      = useState(false);
  const [gpsError,    setGpsError]    = useState(null);

  const watchIdRef = useRef(null);

  const trackingUrl = session
    ? `${window.location.origin}/track/${session.token}`
    : null;

  // Resume existing session when sheet opens
  useEffect(() => {
    if (!open || !user) return;
    const ownerId = profile?.id ?? user.id;
    getMyTrackingSessions(ownerId).then(sessions => {
      // Find matching session for this ride/booking
      const match = sessions.find(s =>
        (rideId && s.ride_id === rideId) ||
        (bookingId && s.booking_id === bookingId)
      );
      if (match) { setSession(match); setTracking(true); }
    }).catch(() => {});
  }, [open, rideId, bookingId]);

  // Start tracking: create session + watchPosition
  const startTracking = async () => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported on this device');
      return;
    }
    setLoading(true);
    setGpsError(null);
    try {
      const ownerId = profile?.id ?? user?.id;
      if (!ownerId) throw new Error('Sign in to share your location');

      const sess = await createTrackingSession({
        ownerId,
        rideId:    rideId    ?? null,
        bookingId: bookingId ?? null,
        ownerRole: ownerRole ?? 'passenger',
        label:     `${profile?.name ?? 'Traveller'}'s live location`,
      });
      setSession(sess);

      // Start GPS watch
      watchIdRef.current = navigator.geolocation.watchPosition(
        async (pos) => {
          const { latitude: lat, longitude: lng, accuracy, speed, heading } = pos.coords;
          try {
            await pushTrackingPing(sess.id, { lat, lng, accuracy, speed, heading });
          } catch { /* silent — best effort */ }
        },
        (err) => {
          setGpsError(err.message);
          setTracking(false);
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
      );

      setTracking(true);
      toast('Live location sharing started!', 'success');
    } catch (err) {
      // If tracking_sessions table doesn't exist, degrade gracefully
      if (err.message?.includes('tracking_sessions') || err.message?.includes('schema cache')) {
        toast('Live tracking not set up yet. Run live_tracking.sql in Supabase SQL Editor.', 'info', 6000);
      } else {
        toast(err.message || 'Could not start tracking', 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  // Stop tracking
  const stopTracking = async () => {
    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (session) {
      try { await stopTrackingSession(session.id); } catch { /* silent */ }
    }
    setSession(null);
    setTracking(false);
    toast('Location sharing stopped', 'info');
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current != null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const copyLink = () => {
    if (!trackingUrl) return;
    navigator.clipboard?.writeText(trackingUrl);
    setCopied(true);
    toast('Tracking link copied!', 'success');
    setTimeout(() => setCopied(false), 3000);
  };

  const shareWhatsApp = () => {
    if (!trackingUrl) return;
    const msg = encodeURIComponent(
      `Track my live location on UniCommute:\n${trackingUrl}`
    );
    window.open(`https://wa.me/?text=${msg}`, '_blank');
  };

  const shareSMS = () => {
    if (!trackingUrl) return;
    window.open(`sms:?body=${encodeURIComponent(`Track my live location: ${trackingUrl}`)}`, '_self');
  };

  const openLink = () => {
    if (trackingUrl) window.open(trackingUrl, '_blank');
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end justify-center">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        />

        {/* Sheet */}
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 340, damping: 30 }}
          className="relative w-full max-w-lg bg-white rounded-t-4xl px-5 pt-4 pb-10 shadow-2xl"
        >
          {/* Handle */}
          <div className="flex justify-center mb-4">
            <div className="w-10 h-1 bg-surface-200 rounded-full" />
          </div>

          {/* Header */}
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-xl font-black text-surface-950">Share Live Location</h3>
              <p className="text-surface-500 text-sm mt-0.5">
                Let family or friends track you in real time
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-surface-100 flex items-center justify-center text-surface-500 hover:bg-surface-200 transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          {/* GPS error */}
          {gpsError && (
            <div className="bg-red-50 border border-red-100 rounded-2xl px-4 py-3 mb-4 flex items-center gap-2">
              <WifiOff size={15} className="text-red-500 flex-shrink-0" />
              <p className="text-red-600 text-sm font-medium">{gpsError}</p>
            </div>
          )}

          {!tracking ? (
            /* ── Not sharing yet ── */
            <div className="space-y-4">
              <div className="bg-brand-50 border border-brand-100 rounded-2xl p-4">
                <div className="flex items-start gap-3">
                  <Shield size={18} className="text-brand-600 mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="font-semibold text-brand-800 text-sm">How it works</p>
                    <ul className="text-brand-700 text-xs mt-1.5 space-y-1">
                      <li>• A unique link is generated just for this trip</li>
                      <li>• Anyone with the link can see your live location</li>
                      <li>• Link expires automatically after 8 hours</li>
                      <li>• You can stop sharing anytime</li>
                    </ul>
                  </div>
                </div>
              </div>

              <Button
                fullWidth
                size="lg"
                loading={loading}
                onClick={startTracking}
                icon={<Share2 size={18} />}
              >
                Start Sharing My Location
              </Button>
            </div>
          ) : (
            /* ── Actively sharing ── */
            <div className="space-y-4">
              {/* Status banner */}
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="bg-green-50 border border-green-200 rounded-2xl px-4 py-3 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0">
                  <motion.div
                    animate={{ scale: [1, 1.2, 1] }}
                    transition={{ duration: 1.5, repeat: Infinity }}
                  >
                    <div className="w-3 h-3 rounded-full bg-green-500" />
                  </motion.div>
                </div>
                <div className="flex-1">
                  <p className="font-bold text-green-800 text-sm">Sharing live location</p>
                  <p className="text-green-600 text-xs">Your GPS is being broadcast in real time</p>
                </div>
                <button
                  onClick={stopTracking}
                  className="px-3 py-1.5 bg-red-100 text-red-600 text-xs font-bold rounded-xl hover:bg-red-200 transition-colors"
                >
                  Stop
                </button>
              </motion.div>

              {/* Tracking link */}
              <div>
                <p className="text-xs font-semibold text-surface-500 mb-2 pl-1">Your tracking link</p>
                <div className="flex items-center gap-2 bg-surface-50 border border-surface-200 rounded-2xl px-4 py-3">
                  <p className="flex-1 text-xs text-surface-700 font-mono truncate">{trackingUrl}</p>
                  <button
                    onClick={copyLink}
                    className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                      copied
                        ? 'bg-green-100 text-green-700'
                        : 'bg-brand-100 text-brand-700 hover:bg-brand-200'
                    }`}
                  >
                    {copied ? <CheckCircle size={12} /> : <Copy size={12} />}
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Share options */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-surface-500 pl-1">Share via</p>

                <ShareOption
                  icon={<MessageCircle size={18} className="text-green-600" />}
                  label="WhatsApp"
                  sublabel="Send link to WhatsApp contact"
                  color="bg-green-50 hover:bg-green-100"
                  onClick={shareWhatsApp}
                />
                <ShareOption
                  icon={<Phone size={18} className="text-blue-600" />}
                  label="SMS"
                  sublabel="Send as a text message"
                  color="bg-blue-50 hover:bg-blue-100"
                  onClick={shareSMS}
                />
                <ShareOption
                  icon={<Share2 size={18} className="text-brand-600" />}
                  label="Share Link"
                  sublabel="Use device share sheet"
                  color="bg-brand-50 hover:bg-brand-100"
                  onClick={() => {
                    if (navigator.share) {
                      navigator.share({
                        title: 'My Live Location',
                        text: `Track my live location on UniCommute`,
                        url: trackingUrl,
                      }).catch(() => {});
                    } else {
                      copyLink();
                    }
                  }}
                />
                <ShareOption
                  icon={<ExternalLink size={18} className="text-surface-600" />}
                  label="Open Preview"
                  sublabel="See how the link looks to others"
                  color="bg-surface-100 hover:bg-surface-200"
                  onClick={openLink}
                />
              </div>

              {/* Stop button */}
              <Button
                fullWidth
                variant="secondary"
                onClick={stopTracking}
                icon={<WifiOff size={16} />}
                className="border-red-200 text-red-600 hover:bg-red-50"
              >
                Stop Sharing Location
              </Button>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
