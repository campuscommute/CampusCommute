import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight, CheckCircle, Clock,
  MapPin, Navigation, Share2, ShieldCheck, WifiOff, Zap
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  getTrackingSession, getTrackingPings,
  subscribeToTracking, subscribeToPings
} from '../services/trackingService';
import Avatar from '../components/ui/Avatar';

// ─── Fix Leaflet default icon path broken by Vite ────────────────────────────
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// ─── Live position marker (pulsing green dot) ─────────────────────────────────
const liveIcon = (isActive) => L.divIcon({
  html: `<div style="
    background:${isActive ? '#22c55e' : '#6b7280'};
    border:3px solid white;
    border-radius:50%;
    width:22px;height:22px;
    box-shadow:0 2px 10px rgba(${isActive ? '34,197,94' : '107,114,128'},0.6);
    ${isActive ? 'animation:pulse 1.5s infinite;' : ''}
  "></div>
  <style>@keyframes pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.3)}}</style>`,
  className: '',
  iconSize:   [22, 22],
  iconAnchor: [11, 11],
});

// ─── Map panner ───────────────────────────────────────────────────────────────
function MapPanner({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (!lat || !lng) return;
    map.panTo([lat, lng], { animate: true, duration: 0.8 });
  }, [lat, lng]);
  return null;
}

// ─── Main public tracking page ────────────────────────────────────────────────
export default function TrackingPage() {
  const { token } = useParams();

  const [session,     setSession]     = useState(null);
  const [pings,       setPings]       = useState([]);   // [[lat,lng],...]
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [currentLat,  setCurrentLat]  = useState(null);
  const [currentLng,  setCurrentLng]  = useState(null);
  const [isActive,    setIsActive]    = useState(false);
  const [copied,      setCopied]      = useState(false);

  const channelsRef = useRef([]);

  // ── Load session + history ────────────────────────────────────────────────
  useEffect(() => {
    if (!token) { setError('Invalid tracking link.'); setLoading(false); return; }

    const load = async () => {
      try {
        if (!/^[0-9a-f]{32}$/.test(token)) {
          setError('This tracking link is invalid.');
          return;
        }

        const sess = await getTrackingSession(token);
        if (!sess) { setError('Tracking session not found.'); return; }

        setSession(sess);

        const expired = !sess.is_active || new Date(sess.expires_at) < new Date();
        setIsActive(!expired);

        if (sess.last_lat && sess.last_lng) {
          setCurrentLat(Number(sess.last_lat));
          setCurrentLng(Number(sess.last_lng));
          setLastUpdated(sess.last_updated);
        }

        // Load breadcrumb history
        const histPings = await getTrackingPings(sess.id, 60);
        setPings(histPings.map(p => [Number(p.lat), Number(p.lng)]));
      } catch {
        setError('Could not load tracking data. The link may have expired.');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [token]);

  // ── Realtime updates ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!session?.id || !isActive) return;

    const ch1 = subscribeToTracking(session.id, ({ lat, lng, isActive: active, updatedAt }) => {
      if (lat && lng) {
        setCurrentLat(Number(lat));
        setCurrentLng(Number(lng));
        setLastUpdated(updatedAt);
      }
      if (!active) setIsActive(false);
    });

    const ch2 = subscribeToPings(session.id, (ping) => {
      setPings(prev => [...prev, [Number(ping.lat), Number(ping.lng)]]);
    });

    channelsRef.current = [ch1, ch2];
    return () => { ch1.unsubscribe(); ch2.unsubscribe(); };
  }, [session?.id, isActive]);

  const timeAgo = (iso) => {
    if (!iso) return null;
    const s = Math.floor((Date.now() - new Date(iso)) / 1000);
    if (s < 10)  return 'just now';
    if (s < 60)  return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    return `${Math.floor(s / 3600)}h ago`;
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: `${session?.owner?.name ?? 'Someone'}'s Live Location`,
        text: `Track their live location on Campus Commute`,
        url: window.location.href,
      }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  if (loading) {
    return (
      <div className="h-screen bg-surface-950 flex flex-col items-center justify-center gap-4">
        <div className="w-10 h-10 border-[3px] border-brand-400 border-t-transparent rounded-full animate-spin" />
        <p className="text-surface-400 text-sm">Loading live location…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-screen bg-surface-950 flex flex-col items-center justify-center px-6 text-center">
        <div className="w-16 h-16 rounded-3xl bg-red-900/40 flex items-center justify-center mb-4">
          <WifiOff size={28} className="text-red-400" />
        </div>
        <p className="text-white text-xl font-black mb-2">Link Not Available</p>
        <p className="text-surface-400 text-sm max-w-xs">{error}</p>
        <p className="text-surface-500 text-xs mt-3">The tracking link may have expired or been deactivated.</p>
      </div>
    );
  }

  const owner     = session?.owner;
  const ride      = session?.ride;
  const fromLabel = ride?.from_label ?? 'Start';
  const toLabel   = ride?.to_label   ?? 'Destination';
  const expiresAt = session?.expires_at ? new Date(session.expires_at) : null;
  const expiresIn = expiresAt ? Math.max(0, Math.floor((expiresAt - Date.now()) / 60000)) : 0;

  // Map center — use current location or Delhi default
  const mapCenter = currentLat && currentLng
    ? [currentLat, currentLng]
    : [28.6139, 77.2090];

  return (
    <div className="h-screen bg-surface-950 flex flex-col overflow-hidden relative">

      {/* ── Top bar ── */}
      <motion.div
        initial={{ y: -60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4 }}
        className="absolute top-0 left-0 right-0 z-[1001]"
      >
        <div className="flex items-center justify-between px-4 pt-12 pb-3 gap-2">

          {/* Brand */}
          <div className="bg-surface-900/90 backdrop-blur-md rounded-2xl px-3 py-2 flex items-center gap-2 border border-surface-700">
            <ShieldCheck size={14} className="text-brand-400" />
            <span className="text-white text-xs font-bold">Campus Commute</span>
          </div>

          {/* Live status */}
          <div className={`bg-surface-900/90 backdrop-blur-md rounded-2xl px-3 py-2 flex items-center gap-2 border ${
            isActive ? 'border-green-500/40' : 'border-surface-700'
          }`}>
            <div className={`w-2 h-2 rounded-full ${isActive ? 'bg-green-400 animate-pulse' : 'bg-surface-500'}`} />
            <span className="text-white text-xs font-semibold">{isActive ? 'Live' : 'Ended'}</span>
            {lastUpdated && isActive && (
              <span className="text-green-300 text-[10px]">{timeAgo(lastUpdated)}</span>
            )}
          </div>

          {/* Share */}
          <button
            onClick={handleShare}
            className="bg-surface-900/90 backdrop-blur-md rounded-2xl px-3 py-2 flex items-center gap-1.5 hover:bg-white/10 transition-colors border border-surface-700"
          >
            {copied
              ? <CheckCircle size={14} className="text-green-400" />
              : <Share2 size={14} className="text-brand-400" />
            }
            <span className="text-white text-xs font-semibold">{copied ? 'Copied!' : 'Share'}</span>
          </button>
        </div>
      </motion.div>

      {/* ── Leaflet Map ── */}
      <div className="flex-1 relative z-0">
        <MapContainer
          center={mapCenter}
          zoom={15}
          style={{ width: '100%', height: '100%' }}
          zoomControl={false}
          attributionControl={false}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='© OpenStreetMap contributors'
          />

          {/* Live position marker */}
          {currentLat && currentLng && (
            <Marker
              position={[currentLat, currentLng]}
              icon={liveIcon(isActive)}
            />
          )}

          {/* Trail polyline */}
          {pings.length > 1 && (
            <Polyline
              positions={pings}
              color="#6172f3"
              weight={4}
              opacity={0.75}
              dashArray="8 5"
            />
          )}

          {/* Follow live position */}
          {isActive && currentLat && currentLng && (
            <MapPanner lat={currentLat} lng={currentLng} />
          )}
        </MapContainer>

        {/* No location yet overlay */}
        {!currentLat && !currentLng && (
          <div className="absolute inset-0 z-[999] flex items-center justify-center bg-surface-950/60 backdrop-blur-sm pointer-events-none">
            <div className="text-center px-6">
              <div className="flex items-center justify-center gap-1.5 mb-3">
                <div className="w-2.5 h-2.5 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-2.5 h-2.5 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-2.5 h-2.5 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
              <p className="text-white font-bold text-sm">Waiting for location update</p>
              <p className="text-surface-400 text-xs mt-1">The map will show when the person starts sharing</p>
            </div>
          </div>
        )}

        <div className="absolute bottom-0 left-0 right-0 h-32 bg-gradient-to-t from-surface-950 to-transparent pointer-events-none z-10" />
      </div>

      {/* ── Bottom card ── */}
      <motion.div
        initial={{ y: 240, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.3, type: 'spring', stiffness: 260, damping: 26 }}
        className="relative z-20 bg-surface-900 rounded-t-4xl border-t border-surface-800 px-5 pt-4 pb-8"
      >
        <div className="flex justify-center mb-4">
          <div className="w-10 h-1 bg-surface-700 rounded-full" />
        </div>

        {/* Person info */}
        <div className="flex items-center gap-3 mb-4">
          <Avatar name={owner?.name ?? 'User'} size="lg" verified={owner?.is_verified} />
          <div className="flex-1 min-w-0">
            <p className="font-black text-white text-base">
              {owner?.name ?? 'Someone'}
              <span className="text-surface-400 font-normal text-sm ml-2">
                ({session?.owner_role === 'driver' ? 'driver' : 'passenger'})
              </span>
            </p>
            {owner?.college && <p className="text-surface-400 text-sm truncate">{owner.college}</p>}
          </div>
          {isActive && (
            <div className="flex flex-col items-center gap-1 flex-shrink-0">
              <div className="w-9 h-9 rounded-2xl bg-green-900/40 border border-green-500/30 flex items-center justify-center">
                <Zap size={16} className="text-green-400" />
              </div>
              <span className="text-green-400 text-[10px] font-bold">LIVE</span>
            </div>
          )}
        </div>

        {/* Route */}
        {ride && (
          <div className="bg-surface-800 rounded-2xl px-4 py-3 mb-3 flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-xs text-surface-400">From</p>
              <p className="font-semibold text-white text-sm truncate">{fromLabel}</p>
            </div>
            <ArrowRight size={14} className="text-brand-400 flex-shrink-0" />
            <div className="flex-1 min-w-0 text-right">
              <p className="text-xs text-surface-400">To</p>
              <p className="font-semibold text-white text-sm truncate">{toLabel}</p>
            </div>
          </div>
        )}

        {/* Info chips */}
        <div className="flex flex-wrap gap-2 mb-3">
          {currentLat && currentLng && (
            <div className="flex items-center gap-1.5 bg-surface-800 rounded-xl px-3 py-1.5">
              <MapPin size={11} className="text-green-400" />
              <span className="text-white text-xs font-mono">
                {Number(currentLat).toFixed(5)}, {Number(currentLng).toFixed(5)}
              </span>
            </div>
          )}
          {pings.length > 0 && (
            <div className="flex items-center gap-1.5 bg-surface-800 rounded-xl px-3 py-1.5">
              <Navigation size={11} className="text-brand-400" />
              <span className="text-white text-xs">{pings.length} updates</span>
            </div>
          )}
          {lastUpdated && (
            <div className="flex items-center gap-1.5 bg-surface-800 rounded-xl px-3 py-1.5">
              <Clock size={11} className="text-surface-400" />
              <span className="text-surface-300 text-xs">{timeAgo(lastUpdated)}</span>
            </div>
          )}
        </div>

        {/* Footer message */}
        {isActive && expiresIn > 0 && (
          <p className="text-center text-surface-500 text-xs">
            Link active for {expiresIn < 60 ? `${expiresIn}m` : `${Math.floor(expiresIn / 60)}h ${expiresIn % 60}m`} more
          </p>
        )}
        {!isActive && (
          <div className="bg-surface-800 rounded-2xl p-3 text-center">
            <p className="text-surface-400 text-sm">Tracking has ended.</p>
          </div>
        )}
      </motion.div>
    </div>
  );
}
