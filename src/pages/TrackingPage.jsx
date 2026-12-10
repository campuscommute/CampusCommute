import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, ArrowRight, Battery, CheckCircle,
  Clock, MapPin, Navigation, RefreshCw, Share2,
  ShieldCheck, User, WifiOff, Zap
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  getTrackingSession, getTrackingPings, subscribeToTracking, subscribeToPings
} from '../services/trackingService';
import Avatar from '../components/ui/Avatar';

// ─── Animated live map with real position dot + breadcrumb trail ──────────────
function TrackingMap({ pings, currentLat, currentLng, fromLabel, toLabel, isActive }) {
  // Map 400×340 viewport. We project the last-known lat/lng onto the SVG.
  // If we have real coords, we show them relative to each other on the canvas.
  const hasPings = pings.length > 0;

  // Normalise pings to SVG coords: map bounding box of pings → 60-340 x, 20-310 y
  const toSVG = (pingsArr, lat, lng) => {
    if (!pingsArr.length) return { x: 200, y: 200 };
    const lats = pingsArr.map(p => p.lat);
    const lngs = pingsArr.map(p => p.lng);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const rangeLatn = maxLat - minLat || 0.001;
    const rangeLng = maxLng - minLng || 0.001;
    // Flip Y because SVG Y increases downwards
    const x = 60 + ((lng - minLng) / rangeLng) * 280;
    const y = 310 - ((lat - minLat) / rangeLatn) * 290;
    return { x: Math.max(20, Math.min(380, x)), y: Math.max(20, Math.min(320, y)) };
  };

  const svgPings = hasPings ? pings.map(p => toSVG(pings, p.lat, p.lng)) : [];
  const currentPos = (hasPings && currentLat && currentLng)
    ? toSVG(pings, currentLat, currentLng)
    : { x: 200, y: 200 };

  // Build polyline points string
  const polyline = svgPings.map(p => `${p.x},${p.y}`).join(' ');

  return (
    <svg viewBox="0 0 400 340" className="w-full h-full" aria-hidden="true">
      {/* Dark road grid */}
      <g stroke="#1e2533" strokeWidth="8" fill="none">
        <line x1="0" y1="170" x2="400" y2="170" />
        <line x1="200" y1="0" x2="200" y2="340" />
        <line x1="0" y1="85"  x2="400" y2="85" />
        <line x1="0" y1="255" x2="400" y2="255" />
        <line x1="100" y1="0" x2="100" y2="340" />
        <line x1="300" y1="0" x2="300" y2="340" />
      </g>

      {/* Buildings */}
      <g fill="#1a1f2e">
        <rect x="20"  y="100" width="55" height="60" rx="4" />
        <rect x="320" y="130" width="60" height="50" rx="4" />
        <rect x="110" y="200" width="45" height="40" rx="3" />
        <rect x="240" y="185" width="50" height="45" rx="3" />
        <rect x="20"  y="200" width="55" height="45" rx="4" />
        <rect x="330" y="200" width="55" height="45" rx="4" />
        <rect x="155" y="20"  width="40" height="55" rx="3" />
        <rect x="215" y="15"  width="40" height="60" rx="3" />
      </g>

      {/* Breadcrumb trail */}
      {svgPings.length > 1 && (
        <>
          {/* Glow trail */}
          <polyline points={polyline} fill="none" stroke="#6172f3" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" opacity="0.15" />
          {/* Main trail */}
          <polyline points={polyline} fill="none" stroke="#6172f3" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 4" />
          {/* Trail dots at each ping */}
          {svgPings.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r="2.5" fill="#6172f3" opacity={0.3 + (i / svgPings.length) * 0.7} />
          ))}
        </>
      )}

      {/* Current position */}
      {isActive ? (
        <g transform={`translate(${currentPos.x}, ${currentPos.y})`}>
          {/* Pulse rings */}
          <motion.circle cx="0" cy="0" r="24" fill="#22c55e" opacity="0.08"
            animate={{ r: [16, 28, 16], opacity: [0.15, 0, 0.15] }}
            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.circle cx="0" cy="0" r="16" fill="#22c55e" opacity="0.12"
            animate={{ r: [10, 20, 10], opacity: [0.2, 0, 0.2] }}
            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
          />
          {/* Core dot */}
          <circle cx="0" cy="0" r="9" fill="#22c55e" />
          <circle cx="0" cy="0" r="4" fill="white" />
          {/* Direction indicator if heading available */}
          <text x="-6" y="-14" fill="#86efac" fontSize="8" fontWeight="700">LIVE</text>
        </g>
      ) : (
        <g transform={`translate(${currentPos.x}, ${currentPos.y})`}>
          <circle cx="0" cy="0" r="9" fill="#6b7280" />
          <circle cx="0" cy="0" r="4" fill="white" />
          <text x="-12" y="-14" fill="#9ca3af" fontSize="8" fontWeight="700">OFFLINE</text>
        </g>
      )}

      {/* From / To labels if no real pings */}
      {!hasPings && (
        <>
          <g transform="translate(80, 290)">
            <circle cx="0" cy="0" r="6" fill="#6172f3" />
            <text x="-20" y="-10" fill="#a5bcfd" fontSize="8" fontWeight="600">{fromLabel?.slice(0, 10) ?? 'Start'}</text>
          </g>
          <g transform="translate(320, 70)">
            <circle cx="0" cy="0" r="6" fill="#ef4444" />
            <text x="-16" y="-10" fill="#fca5a5" fontSize="8" fontWeight="600">{toLabel?.slice(0, 10) ?? 'End'}</text>
          </g>
          {/* Default animated path */}
          <motion.path
            d="M 80 290 C 150 230 200 180 320 70"
            stroke="#6172f3" strokeWidth="3" fill="none" strokeLinecap="round"
            strokeDasharray="400"
            animate={{ strokeDashoffset: [400, 0] }}
            transition={{ duration: 2.5, ease: 'easeInOut' }}
          />
        </>
      )}

      {/* Status chip */}
      <motion.g initial={{ opacity: 0, scale: 0 }} animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.8, type: 'spring' }}>
        <rect x={isActive ? "10" : "10"} y="10" width={isActive ? "90" : "100"} height="22" rx="6"
          fill={isActive ? '#22c55e' : '#6b7280'} opacity="0.9" />
        <text x={isActive ? "55" : "60"} y="24" fill="white" fontSize="9" fontWeight="700" textAnchor="middle">
          {isActive ? '● LIVE TRACKING' : '○ TRACKING ENDED'}
        </text>
      </motion.g>
    </svg>
  );
}

// ─── Main public tracking page ────────────────────────────────────────────────
export default function TrackingPage() {
  const { token } = useParams();

  const [session,     setSession]     = useState(null);
  const [pings,       setPings]       = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [currentLat,  setCurrentLat]  = useState(null);
  const [currentLng,  setCurrentLng]  = useState(null);
  const [isActive,    setIsActive]    = useState(false);
  const [copied,      setCopied]      = useState(false);

  const channelsRef = useRef([]);

  // Load session + pings
  useEffect(() => {
    if (!token) { setError('Invalid tracking link.'); setLoading(false); return; }

    const load = async () => {
      try {
        // Validate token format — should be 32 hex chars from gen_random_bytes(16)
        if (!token || !/^[0-9a-f]{32}$/.test(token)) {
          setError('This tracking link is invalid.');
          return;
        }

        const sess = await getTrackingSession(token);

        if (!sess) { setError('Tracking session not found or expired.'); return; }
        if (!sess.is_active || new Date(sess.expires_at) < new Date()) {
          setSession(sess);
          setIsActive(false);
          setLoading(false);
          return;
        }

        setSession(sess);
        setIsActive(true);
        if (sess.last_lat && sess.last_lng) {
          setCurrentLat(Number(sess.last_lat));
          setCurrentLng(Number(sess.last_lng));
          setLastUpdated(sess.last_updated);
        }

        // Load breadcrumb pings
        const histPings = await getTrackingPings(sess.id, 50);
        setPings(histPings);
      } catch {
        // Never expose raw Supabase errors to anonymous viewers
        setError('Could not load tracking data. The link may be invalid or expired.');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [token]);

  // Subscribe to live updates once session loaded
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
      setPings(prev => [...prev, ping]);
    });

    channelsRef.current = [ch1, ch2];

    return () => {
      ch1.unsubscribe();
      ch2.unsubscribe();
    };
  }, [session?.id, isActive]);

  const timeAgo = (iso) => {
    if (!iso) return null;
    const s = Math.floor((Date.now() - new Date(iso)) / 1000);
    if (s < 10)  return 'just now';
    if (s < 60)  return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    return `${Math.floor(s / 3600)}h ago`;
  };

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: `${session?.owner?.name ?? 'Someone'}'s Live Location`,
        text: `Track ${session?.owner?.name ?? 'this person'}'s live location on Campus Commute`,
        url: window.location.href,
      }).catch(() => {});
    } else {
      handleCopyLink();
    }
  };

  if (loading) {
    return (
      <div className="h-screen bg-surface-950 flex flex-col items-center justify-center gap-4">
        <div className="w-10 h-10 border-[3px] border-brand-400 border-t-transparent rounded-full animate-spin" />
        <p className="text-surface-400 text-sm font-medium">Loading live location…</p>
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
        <p className="text-surface-600 text-xs mt-4">The tracking link may have expired or been deactivated.</p>
      </div>
    );
  }

  const owner = session?.owner;
  const ride  = session?.ride;
  const fromLabel = ride?.from_label ?? session?.label ?? 'Starting point';
  const toLabel   = ride?.to_label   ?? 'Destination';
  const expiresAt = session?.expires_at ? new Date(session.expires_at) : null;
  const expiresIn = expiresAt ? Math.max(0, Math.floor((expiresAt - Date.now()) / 60000)) : 0;

  return (
    <div className="h-screen bg-surface-950 flex flex-col overflow-hidden relative">

      {/* Top header */}
      <motion.div
        initial={{ y: -60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="absolute top-0 left-0 right-0 z-20"
      >
        <div className="flex items-center justify-between px-4 pt-12 pb-3 gap-3">
          {/* Campus Commute brand */}
          <div className="glass-dark rounded-2xl px-3 py-2 flex items-center gap-2">
            <ShieldCheck size={14} className="text-brand-400" />
            <span className="text-white text-xs font-bold">Campus Commute</span>
          </div>

          {/* Live status */}
          <div className={`glass-dark rounded-2xl px-3 py-2 flex items-center gap-2 ${
            isActive ? 'border border-green-500/30' : 'border border-surface-700'
          }`}>
            <div className={`w-2 h-2 rounded-full ${isActive ? 'bg-green-400 animate-pulse' : 'bg-surface-500'}`} />
            <span className="text-white text-xs font-semibold">
              {isActive ? 'Live' : 'Ended'}
            </span>
            {lastUpdated && (
              <span className="text-surface-400 text-xs">{timeAgo(lastUpdated)}</span>
            )}
          </div>

          {/* Share */}
          <button
            onClick={handleShare}
            className="glass-dark rounded-2xl px-3 py-2 flex items-center gap-1.5 hover:bg-white/10 transition-colors"
          >
            {copied
              ? <CheckCircle size={14} className="text-green-400" />
              : <Share2 size={14} className="text-brand-400" />
            }
            <span className="text-white text-xs font-semibold">{copied ? 'Copied!' : 'Share'}</span>
          </button>
        </div>
      </motion.div>

      {/* Map */}
      <div className="flex-1 relative bg-surface-950">
        <TrackingMap
          pings={pings}
          currentLat={currentLat}
          currentLng={currentLng}
          fromLabel={fromLabel}
          toLabel={toLabel}
          isActive={isActive}
        />
        <div className="absolute bottom-0 left-0 right-0 h-52 bg-gradient-to-t from-surface-950 to-transparent pointer-events-none" />
      </div>

      {/* Bottom card */}
      <motion.div
        initial={{ y: 240, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.3, type: 'spring', stiffness: 260, damping: 26 }}
        className="relative z-20 bg-surface-900 rounded-t-4xl border-t border-surface-800 px-5 pt-4 pb-8"
      >
        {/* Handle */}
        <div className="flex justify-center mb-4">
          <div className="w-10 h-1 bg-surface-700 rounded-full" />
        </div>

        {/* Person row */}
        <div className="flex items-center gap-3 mb-4">
          <Avatar name={owner?.name ?? 'User'} size="lg" verified={owner?.is_verified} />
          <div className="flex-1 min-w-0">
            <p className="font-black text-white text-base">
              {owner?.name ?? 'Someone'}
              <span className="text-surface-400 font-normal text-sm ml-2">
                {session?.owner_role === 'driver' ? '(driver)' : '(passenger)'}
              </span>
            </p>
            {owner?.college && (
              <p className="text-surface-400 text-sm truncate">{owner.college}</p>
            )}
          </div>
          {/* Live ping indicator */}
          {isActive && (
            <div className="flex flex-col items-center gap-1">
              <div className="w-9 h-9 rounded-2xl bg-green-900/40 border border-green-500/30 flex items-center justify-center">
                <Zap size={16} className="text-green-400" />
              </div>
              <span className="text-green-400 text-[10px] font-bold">LIVE</span>
            </div>
          )}
        </div>

        {/* Route strip */}
        {ride && (
          <div className="bg-surface-800 rounded-2xl px-4 py-3 mb-4 flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-xs text-surface-400 font-medium">From</p>
              <p className="font-semibold text-white text-sm truncate">{fromLabel}</p>
            </div>
            <ArrowRight size={14} className="text-brand-400 flex-shrink-0" />
            <div className="flex-1 min-w-0 text-right">
              <p className="text-xs text-surface-400 font-medium">To</p>
              <p className="font-semibold text-white text-sm truncate">{toLabel}</p>
            </div>
          </div>
        )}

        {/* Info chips */}
        <div className="flex flex-wrap gap-2 mb-4">
          {currentLat && currentLng && (
            <div className="flex items-center gap-1.5 bg-surface-800 rounded-xl px-3 py-1.5">
              <MapPin size={12} className="text-green-400" />
              <span className="text-white text-xs font-mono">
                {Number(currentLat).toFixed(5)}, {Number(currentLng).toFixed(5)}
              </span>
            </div>
          )}
          {pings.length > 0 && (
            <div className="flex items-center gap-1.5 bg-surface-800 rounded-xl px-3 py-1.5">
              <Navigation size={12} className="text-brand-400" />
              <span className="text-white text-xs font-semibold">{pings.length} location updates</span>
            </div>
          )}
          {lastUpdated && (
            <div className="flex items-center gap-1.5 bg-surface-800 rounded-xl px-3 py-1.5">
              <Clock size={12} className="text-surface-400" />
              <span className="text-surface-300 text-xs">Updated {timeAgo(lastUpdated)}</span>
            </div>
          )}
          {!isActive && (
            <div className="flex items-center gap-1.5 bg-surface-800 rounded-xl px-3 py-1.5">
              <WifiOff size={12} className="text-surface-500" />
              <span className="text-surface-400 text-xs">Tracking ended</span>
            </div>
          )}
        </div>

        {/* Expiry notice */}
        {isActive && expiresIn > 0 && (
          <div className="text-center">
            <p className="text-surface-500 text-xs">
              Link active for {expiresIn < 60 ? `${expiresIn} min` : `${Math.floor(expiresIn / 60)}h ${expiresIn % 60}m`} more
            </p>
          </div>
        )}

        {!isActive && (
          <div className="bg-surface-800 rounded-2xl p-3 text-center">
            <p className="text-surface-400 text-sm">
              This tracking session has ended. The person has stopped sharing their location.
            </p>
          </div>
        )}
      </motion.div>
    </div>
  );
}
