import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, ChevronUp, Locate,
  MapPin, Navigation, Phone, Share2, X, Wifi, WifiOff
} from 'lucide-react';
import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import { getBooking } from '../services/bookingsService';
import { getRide, subscribeToRideLocation, updateRideLocation } from '../services/ridesService';
import {
  createTrackingSession, pushTrackingPing, stopTrackingSession,
} from '../services/trackingService';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/Toast';
import Button from '../components/ui/Button';
import Avatar from '../components/ui/Avatar';
import ShareLocationSheet from '../components/rides/ShareLocationSheet';

// ─── Fix Leaflet default icon path broken by Vite bundling ───────────────────
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// ─── Custom car marker icon ───────────────────────────────────────────────────
const carIcon = L.divIcon({
  html: `
    <div style="
      background:#4a51e8;
      border:3px solid white;
      border-radius:50%;
      width:36px;height:36px;
      display:flex;align-items:center;justify-content:center;
      box-shadow:0 2px 12px rgba(74,81,232,0.5);
      font-size:16px;
    ">🚗</div>`,
  className: '',
  iconSize:   [36, 36],
  iconAnchor: [18, 18],
});

const pickupIcon = L.divIcon({
  html: `<div style="
    background:#22c55e;border:3px solid white;border-radius:50%;
    width:20px;height:20px;box-shadow:0 2px 8px rgba(34,197,94,0.5);
  "></div>`,
  className: '',
  iconSize:   [20, 20],
  iconAnchor: [10, 10],
});

const destIcon = L.divIcon({
  html: `<div style="
    background:#ef4444;border:3px solid white;border-radius:50%;
    width:20px;height:20px;box-shadow:0 2px 8px rgba(239,68,68,0.5);
  "></div>`,
  className: '',
  iconSize:   [20, 20],
  iconAnchor: [10, 10],
});

// ─── Map panner: smoothly moves the view to follow the driver ─────────────────
function MapPanner({ lat, lng, shouldFollow }) {
  const map = useMap();
  useEffect(() => {
    if (!lat || !lng || !shouldFollow) return;
    map.panTo([lat, lng], { animate: true, duration: 0.8 });
  }, [lat, lng, shouldFollow]);
  return null;
}

// ─── Re-center button (overlay on map) ───────────────────────────────────────
function RecenterButton({ lat, lng, onClick }) {
  if (!lat || !lng) return null;
  return (
    <button
      onClick={onClick}
      className="absolute bottom-56 right-4 z-[1000] w-10 h-10 bg-white rounded-2xl shadow-lg flex items-center justify-center hover:bg-surface-50 transition-colors border border-surface-100"
      title="Re-center map"
    >
      <Locate size={18} className="text-brand-600" />
    </button>
  );
}

// ─── Waiting-for-GPS overlay shown over the map ───────────────────────────────
function WaitingOverlay({ isDriver, onStart, locationSharing, gpsError }) {
  if (locationSharing) return null;
  return (
    <div className="absolute inset-0 z-[999] flex flex-col items-center justify-center bg-surface-950/70 backdrop-blur-sm">
      <div className="bg-surface-900 rounded-3xl p-6 mx-6 text-center border border-surface-700 max-w-xs w-full">
        {isDriver ? (
          <>
            <div className="w-14 h-14 rounded-2xl bg-brand-900/50 border border-brand-500/30 flex items-center justify-center mx-auto mb-4">
              <Wifi size={24} className="text-brand-400" />
            </div>
            <p className="text-white font-black text-base mb-1">Share your live location</p>
            <p className="text-surface-400 text-sm mb-4">
              Passengers will see you on the map in real time
            </p>
            {gpsError && (
              <p className="text-red-400 text-xs mb-3">{gpsError}</p>
            )}
            <button
              onClick={onStart}
              className="w-full py-3 bg-green-600 hover:bg-green-700 text-white font-bold rounded-2xl transition-colors"
            >
              Start Sharing Location
            </button>
          </>
        ) : (
          <>
            <div className="w-14 h-14 rounded-2xl bg-surface-800 flex items-center justify-center mx-auto mb-4">
              <MapPin size={24} className="text-surface-400" />
            </div>
            <p className="text-white font-bold text-base mb-1">Waiting for driver's location</p>
            <p className="text-surface-400 text-sm">
              The map will update automatically once the driver starts sharing
            </p>
            <div className="flex items-center justify-center gap-1.5 mt-4">
              <div className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '0ms' }} />
              <div className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '150ms' }} />
              <div className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function LiveRidePage() {
  const toast    = useToast();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [searchParams] = useSearchParams();

  const bookingId = searchParams.get('bookingId');
  const rideId    = searchParams.get('rideId');
  const isDriver  = searchParams.get('driver') === 'true';

  const [booking,         setBooking]         = useState(null);
  const [ride,            setRide]            = useState(null);
  const [dataLoading,     setDataLoading]     = useState(true);
  const [cardExpanded,    setCardExpanded]     = useState(true);
  const [sosActive,       setSosActive]       = useState(false);
  const [detailsOpen,     setDetailsOpen]     = useState(false);
  const [shareOpen,       setShareOpen]       = useState(false);
  const [driverLat,       setDriverLat]       = useState(null);
  const [driverLng,       setDriverLng]       = useState(null);
  const [locationSharing, setLocationSharing] = useState(false);
  const [gpsError,        setGpsError]        = useState(null);
  const [followDriver,    setFollowDriver]     = useState(true);
  const [trail,           setTrail]           = useState([]);  // breadcrumb path [[lat,lng],...]
  const [lastUpdate,      setLastUpdate]      = useState(null);

  const watchIdRef      = useRef(null);
  const sosSessionRef   = useRef(null);  // tracking session created for SOS

  // ── Load ride/booking data ────────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      try {
        if (bookingId) {
          const b = await getBooking(bookingId);
          setBooking(b);
          setRide(b?.ride ?? null);
          // Seed initial position from DB if already set
          if (b?.ride?.current_lat && b?.ride?.current_lng) {
            const lat = Number(b.ride.current_lat);
            const lng = Number(b.ride.current_lng);
            setDriverLat(lat);
            setDriverLng(lng);
            setTrail([[lat, lng]]);
          }
        } else if (rideId) {
          const r = await getRide(rideId);
          setRide(r);
          if (r?.current_lat && r?.current_lng) {
            const lat = Number(r.current_lat);
            const lng = Number(r.current_lng);
            setDriverLat(lat);
            setDriverLng(lng);
            setTrail([[lat, lng]]);
          }
        }
      } catch {
        toast('Could not load ride details', 'error');
      } finally {
        setDataLoading(false);
      }
    };
    load();
  }, [bookingId, rideId]);

  // ── Passenger: subscribe to driver's real-time location ──────────────────
  useEffect(() => {
    const targetRideId = ride?.id;
    if (!targetRideId || isDriver) return;

    const channel = subscribeToRideLocation(targetRideId, ({ lat, lng, status }) => {
      if (lat && lng) {
        const numLat = Number(lat);
        const numLng = Number(lng);
        setDriverLat(numLat);
        setDriverLng(numLng);
        setLastUpdate(new Date());
        setTrail(prev => {
          const next = [...prev, [numLat, numLng]];
          return next.length > 100 ? next.slice(-100) : next;
        });
      } else if (lat === null && lng === null) {
        // Driver turned off location — alert passengers
        toast('Driver turned off location sharing. Stay alert and use SOS if needed.', 'warning', 7000);
      }
      if (status === 'completed') {
        toast('Ride completed!', 'success');
        navigate('/my-rides');
      }
    });

    return () => { channel.unsubscribe(); };
  }, [ride?.id, isDriver]);

  // ── Driver: GPS → Supabase ───────────────────────────────────────────────
  const startLocationSharing = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported on this device');
      return;
    }
    setGpsError(null);
    setLocationSharing(true);

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setDriverLat(lat);
        setDriverLng(lng);
        setLastUpdate(new Date());
        setTrail(prev => {
          const next = [...prev, [lat, lng]];
          return next.length > 100 ? next.slice(-100) : next;
        });
        if (ride?.id) {
          try { await updateRideLocation(ride.id, { lat, lng }); } catch { /* silent */ }
        }
      },
      (err) => {
        setGpsError(err.code === 1 ? 'Location access denied. Please allow location in browser settings.' : err.message);
        setLocationSharing(false);
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 }
    );
  }, [ride?.id]);

  const stopLocationSharing = async (silent = false) => {
    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setLocationSharing(false);

    // If driver turns off location during an active ride — write null to DB
    // so passengers see "location off" instead of stale coords
    if (ride?.id && !silent) {
      try {
        await updateRideLocation(ride.id, { lat: null, lng: null });
      } catch { /* silent */ }
      toast('You turned off location sharing. Passengers have been notified.', 'info', 4000);
    }
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
    };
  }, []);

  // Derive display values
  const driver      = ride?.driver ?? null;
  const driverName  = driver?.name ?? 'Your Driver';
  const vehicle     = [ride?.vehicle_model, ride?.vehicle_color].filter(Boolean).join(' · ') || 'Vehicle';
  const plate       = ride?.vehicle_plate ?? '—';
  const fromLabel   = ride?.from_label ?? 'Pickup';
  const toLabel     = ride?.to_label   ?? 'Destination';
  const rideTime    = ride?.time       ?? '—';
  const fare        = booking?.total_amount ?? ride?.price_per_seat ?? '—';
  const otp         = booking?.otp ?? '—';
  const driverPhone = driver?.phone ?? null;
  const hasLiveLocation = !!(driverLat && driverLng);

  // Default map center — New Delhi if no coords yet
  const defaultCenter = hasLiveLocation ? [driverLat, driverLng] : [28.6139, 77.2090];

  const handleSOS = async () => {
    setSosActive(true);
    setTimeout(() => setSosActive(false), 4000);

    const ec = profile?.emergency_contact;
    if (!ec?.phone) {
      toast('Set an emergency contact in your profile to send SOS alerts.', 'error', 5000);
      return;
    }

    const riderName  = profile?.name ?? 'A passenger';
    const driverInfo = driverName !== 'Your Driver' ? driverName : null;
    const plateInfo  = plate !== '—' ? plate : null;
    const rideTime12 = rideTime;

    // Create a live tracking session so the link stays live
    let liveLink = null;
    try {
      const ownerId = profile?.id ?? user?.id;
      if (ownerId) {
        // Reuse existing session if already created for this SOS
        if (!sosSessionRef.current) {
          const sess = await createTrackingSession({
            ownerId,
            rideId:    ride?.id ?? null,
            bookingId: booking?.id ?? null,
            ownerRole: isDriver ? 'driver' : 'passenger',
            label:     `${riderName}'s live location — SOS`,
          });
          sosSessionRef.current = sess;
          // Push current position immediately
          if (hasLiveLocation) {
            await pushTrackingPing(sess.id, {
              lat: driverLat, lng: driverLng,
              accuracy: null, speed: null, heading: null,
            });
          }
        }
        liveLink = `${window.location.origin}/track/${sosSessionRef.current.token}`;
      }
    } catch { /* fall back to static coords */ }

    // Build the WhatsApp message
    const locationLine = liveLink
      ? `📍 *Live tracking link (updates in real-time):*\n${liveLink}`
      : hasLiveLocation
        ? `📍 *Last known location:*\nhttps://maps.google.com/?q=${driverLat},${driverLng}`
        : '📍 Location: Not available yet';

    const lines = [
      `🚨 *URGENT — Campus Commute Safety Alert*`,
      ``,
      `*${riderName}* has pressed the SOS button during their ride.`,
      ``,
      locationLine,
      `🗺️ *Route:* ${fromLabel} → ${toLabel}`,
      rideTime12 ? `🕐 *Ride time:* ${rideTime12}` : null,
      driverInfo ? `🚗 *Driver:* ${driverInfo}${plateInfo ? ` · ${plateInfo}` : ''}` : null,
      ``,
      `Please check on them immediately or contact local emergency services.`,
    ].filter(Boolean).join('\n');

    const whatsappUrl = `https://wa.me/91${ec.phone}?text=${encodeURIComponent(lines)}`;
    window.open(whatsappUrl, '_blank');

    // Also start sharing this rider's own GPS in background
    if (!isDriver && navigator.geolocation && sosSessionRef.current) {
      navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
          await pushTrackingPing(sosSessionRef.current.id, {
            lat: pos.coords.latitude, lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy, speed: null, heading: null,
          });
        } catch { /* silent */ }
      }, () => {});
    }

    toast(`SOS sent to ${ec.name || 'your contact'} via WhatsApp with live tracking link!`, 'error', 6000);
  };

  const timeAgo = (d) => {
    if (!d) return null;
    const s = Math.floor((Date.now() - d) / 1000);
    if (s < 10)  return 'just now';
    if (s < 60)  return `${s}s ago`;
    return `${Math.floor(s / 60)}m ago`;
  };

  if (dataLoading) {
    return (
      <div className="h-screen bg-surface-950 flex items-center justify-center">
        <div className="w-8 h-8 border-[3px] border-brand-400 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const showWaiting = isDriver ? !locationSharing : !hasLiveLocation;

  return (
    <div className="h-screen bg-surface-950 flex flex-col overflow-hidden relative">

      {/* ── Top status bar ── */}
      <motion.div
        initial={{ y: -60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="absolute top-0 left-0 right-0 z-[1001] pt-safe"
      >
        <div className="flex items-center justify-between px-4 pt-14 pb-3 gap-2">

          {/* Status pill */}
          <div className={`rounded-2xl px-3.5 py-2 flex items-center gap-2 backdrop-blur-md border ${
            hasLiveLocation
              ? 'bg-green-900/80 border-green-500/30'
              : 'bg-surface-900/80 border-surface-700'
          }`}>
            <div className={`w-2 h-2 rounded-full ${hasLiveLocation ? 'bg-green-400 animate-pulse' : 'bg-amber-400 animate-pulse'}`} />
            <span className="text-white text-xs font-semibold">
              {hasLiveLocation
                ? isDriver ? 'Sharing location' : 'Live tracking'
                : isDriver ? 'Location off' : 'Waiting for driver'}
            </span>
            {lastUpdate && hasLiveLocation && (
              <span className="text-green-300 text-[10px]">{timeAgo(lastUpdate)}</span>
            )}
          </div>

          {/* Route label */}
          <div className="bg-surface-900/80 backdrop-blur-md rounded-2xl px-3 py-2 flex items-center gap-1.5 border border-surface-700 max-w-[160px]">
            <MapPin size={12} className="text-brand-400 flex-shrink-0" />
            <span className="text-white text-xs font-semibold truncate">
              {fromLabel.split(' ').slice(0, 2).join(' ')} → {toLabel.split(' ').slice(0, 2).join(' ')}
            </span>
          </div>
        </div>

        {/* Driver: location sharing toggle bar */}
        {isDriver && (
          <div className="px-4 pb-2">
            <div className={`rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 backdrop-blur-md border ${
              locationSharing ? 'bg-green-900/80 border-green-500/30' : 'bg-surface-900/80 border-surface-700'
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                {locationSharing
                  ? <Wifi size={15} className="text-green-400 flex-shrink-0" />
                  : <WifiOff size={15} className="text-surface-400 flex-shrink-0" />
                }
                <div className="min-w-0">
                  <span className="text-white text-xs font-semibold block">
                    {locationSharing ? 'Broadcasting live location' : 'Location sharing paused'}
                  </span>
                  {gpsError && <span className="text-red-300 text-[10px] block truncate">{gpsError}</span>}
                </div>
              </div>
              <button
                onClick={locationSharing ? stopLocationSharing : startLocationSharing}
                className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  locationSharing
                    ? ride?.status === 'active'
                      ? 'bg-surface-700 text-surface-400 cursor-not-allowed opacity-60'
                      : 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-green-600 hover:bg-green-700 text-white'
                }`}
                disabled={locationSharing && ride?.status === 'active'}
                title={locationSharing && ride?.status === 'active' ? 'Cannot turn off during active ride' : ''}
              >
                {locationSharing ? (ride?.status === 'active' ? 'Active' : 'Stop') : 'Start'}
              </button>
            </div>
          </div>
        )}
      </motion.div>

      {/* ── Map ── */}
      <div className="flex-1 relative z-0">
        <MapContainer
          center={defaultCenter}
          zoom={15}
          style={{ width: '100%', height: '100%' }}
          zoomControl={false}
          attributionControl={false}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='© OpenStreetMap contributors'
          />

          {/* Driver / live position marker */}
          {hasLiveLocation && (
            <Marker position={[driverLat, driverLng]} icon={carIcon} />
          )}

          {/* Breadcrumb trail */}
          {trail.length > 1 && (
            <Polyline
              positions={trail}
              color="#6172f3"
              weight={4}
              opacity={0.8}
              dashArray="8 4"
            />
          )}

          {/* Auto-follow driver */}
          <MapPanner lat={driverLat} lng={driverLng} shouldFollow={followDriver} />
        </MapContainer>

        {/* Re-center button */}
        <RecenterButton
          lat={driverLat}
          lng={driverLng}
          onClick={() => setFollowDriver(true)}
        />

        {/* Waiting overlay */}
        {showWaiting && (
          <WaitingOverlay
            isDriver={isDriver}
            locationSharing={locationSharing}
            gpsError={gpsError}
            onStart={startLocationSharing}
          />
        )}

        {/* Gradient fade to bottom card */}
        <div className="absolute bottom-0 left-0 right-0 h-32 bg-gradient-to-t from-surface-950 to-transparent pointer-events-none z-10" />
      </div>

      {/* ── Bottom info card ── */}
      <motion.div
        initial={{ y: 220, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.3, type: 'spring', stiffness: 280, damping: 26 }}
        className="relative z-20 bg-surface-900 rounded-t-4xl border-t border-surface-800 px-5 pb-safe"
      >
        {/* Pull handle */}
        <div
          className="flex justify-center pt-3 pb-2 cursor-pointer"
          onClick={() => setCardExpanded(v => !v)}
        >
          <div className="w-10 h-1 bg-surface-700 rounded-full" />
        </div>

        {/* Driver row */}
        <div className="flex items-center gap-3 py-3 border-b border-surface-800">
          <Avatar name={driverName} size="md" verified={driver?.is_verified} />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-white text-sm">
              {isDriver ? 'You are driving' : `${driverName} is on the way`}
            </p>
            <p className="text-surface-400 text-xs truncate">
              {vehicle}{plate !== '—' ? ` · ${plate}` : ''}
            </p>
          </div>
          {hasLiveLocation && (
            <div className="text-right flex-shrink-0">
              <p className="text-xs text-surface-400">Location</p>
              <p className="text-green-400 text-xs font-mono">
                {Number(driverLat).toFixed(4)}, {Number(driverLng).toFixed(4)}
              </p>
            </div>
          )}
        </div>

        {/* Route progress */}
        <div className="py-2.5 border-b border-surface-800">
          <div className="flex justify-between text-xs text-surface-400 font-medium mb-1.5">
            <span className="flex items-center gap-1 max-w-[40%] truncate">
              <MapPin size={10} className="flex-shrink-0" /> {fromLabel.split(' ').slice(0, 2).join(' ')}
            </span>
            <span className="text-brand-400 font-semibold">{fromLabel} → {toLabel}</span>
            <span className="flex items-center gap-1 max-w-[40%] truncate justify-end">
              <Navigation size={10} className="flex-shrink-0" /> {toLabel.split(' ').slice(0, 2).join(' ')}
            </span>
          </div>
          <div className="h-1.5 bg-surface-800 rounded-full overflow-hidden">
            <motion.div
              className="h-full bg-gradient-to-r from-brand-600 to-brand-400 rounded-full"
              initial={{ width: '0%' }}
              animate={{ width: hasLiveLocation ? '45%' : '10%' }}
              transition={{ duration: 1.5, delay: 0.5, ease: 'easeOut' }}
            />
          </div>
        </div>

        {/* Action buttons */}
        <AnimatePresence>
          {cardExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="overflow-hidden"
            >
              <div className="flex gap-2.5 pt-3 pb-4">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Share2 size={15} />}
                  onClick={() => setShareOpen(true)}
                  className="flex-1 bg-surface-800 text-white hover:bg-surface-700 rounded-2xl"
                >
                  Share
                </Button>
                <motion.button
                  onClick={handleSOS}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  animate={sosActive ? { scale: [1,1.1,1] } : {}}
                  transition={sosActive ? { duration: 0.5, repeat: 3 } : {}}
                  className={`w-14 h-9 rounded-2xl flex items-center justify-center font-bold text-sm flex-shrink-0 transition-colors ${
                    sosActive ? 'bg-red-700 text-white' : 'bg-red-600 hover:bg-red-700 text-white'
                  }`}
                >
                  SOS
                </motion.button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<ChevronUp size={15} />}
                  onClick={() => setDetailsOpen(true)}
                  className="flex-1 bg-surface-800 text-white hover:bg-surface-700 rounded-2xl"
                >
                  Details
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* ── Ride Details slide-up ── */}
      <AnimatePresence>
        {detailsOpen && (
          <motion.div
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 350, damping: 30 }}
            className="absolute inset-x-0 bottom-0 z-30 bg-surface-900 rounded-t-4xl border-t border-surface-800 p-6"
          >
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-bold text-white">Ride Details</h3>
              <button
                onClick={() => setDetailsOpen(false)}
                className="w-8 h-8 rounded-full bg-surface-800 flex items-center justify-center text-surface-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            {[
              { label: 'Driver',      value: driverName },
              { label: 'Vehicle',     value: vehicle },
              { label: 'Plate',       value: plate },
              { label: 'Route',       value: `${fromLabel} → ${toLabel}` },
              { label: 'Pickup Time', value: rideTime },
              { label: 'Fare',        value: fare !== '—' ? `₹${fare}` : '—' },
              ...(!isDriver ? [{ label: 'OTP', value: otp }] : []),
              { label: 'GPS',         value: hasLiveLocation ? `${Number(driverLat).toFixed(5)}, ${Number(driverLng).toFixed(5)}` : 'Not available' },
            ].map(item => (
              <div key={item.label} className="flex justify-between py-3 border-b border-surface-800 last:border-0">
                <span className="text-surface-400 text-sm">{item.label}</span>
                <span className={`text-sm font-semibold ${item.label === 'OTP' ? 'text-amber-400 font-mono' : item.label === 'GPS' ? 'text-green-400 font-mono text-xs' : 'text-white'}`}>
                  {item.value}
                </span>
              </div>
            ))}
            {!isDriver && (
              <div className="pt-4">
                <Button
                  fullWidth
                  variant="danger"
                  icon={<Phone size={16} />}
                  onClick={() => {
                    if (driverPhone) window.open(`tel:${driverPhone}`, '_self');
                    else toast("Driver's contact is not available", 'info');
                  }}
                >
                  Call Driver
                </Button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Share Location Sheet ── */}
      <ShareLocationSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        rideId={ride?.id ?? null}
        bookingId={booking?.id ?? null}
        ownerRole={isDriver ? 'driver' : 'passenger'}
      />

      {/* ── SOS overlay ── */}
      <AnimatePresence>
        {sosActive && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-40 bg-red-950/80 flex items-center justify-center backdrop-blur-sm"
          >
            <motion.div
              animate={{ scale: [1, 1.05, 1] }}
              transition={{ duration: 0.6, repeat: Infinity }}
              className="text-center"
            >
              <div className="w-24 h-24 rounded-full bg-red-600 mx-auto mb-4 flex items-center justify-center shadow-2xl">
                <AlertTriangle size={40} className="text-white" />
              </div>
              <p className="text-white text-xl font-black">SOS Activated</p>
              <p className="text-red-300 text-sm mt-1">Alerting your emergency contacts…</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
