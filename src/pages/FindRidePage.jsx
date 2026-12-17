import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight, Calendar, ChevronDown, Clock,
  Locate, MapPin, Search, SlidersHorizontal, X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { searchRides, getUserLocation } from '../services/ridesService';
import LocationInput from '../components/ui/LocationInput';
import RideCard from '../components/rides/RideCard';
import Button from '../components/ui/Button';
import { RideCardSkeleton } from '../components/ui/Skeleton';
import BookingModal from '../components/rides/BookingModal';
import RideDetailsModal from '../components/rides/RideDetailsModal';
import { useToast } from '../components/ui/Toast';

// ─── Filter chip definitions ───────────────────────────────────────────────────
const FILTERS = [
  { key: 'All',           label: '🔍 All'           },
  { key: 'Nearest',       label: '📍 Nearest'       },
  { key: 'Cheapest',      label: '💸 Cheapest'      },
  { key: 'Earliest',      label: '⏰ Earliest'      },
  { key: 'Women Only',    label: '👩 Women Only'    },
  { key: 'Verified Only', label: '🎓 Verified Only' },
];

const todayISO    = new Date().toISOString().split('T')[0];
const tomorrowISO = (() => { const t = new Date(); t.setDate(t.getDate() + 1); return t.toISOString().split('T')[0]; })();
const maxDate     = (() => { const t = new Date(); t.setDate(t.getDate() + 30); return t.toISOString().split('T')[0]; })();

const toDisplayDate = (iso) => {
  if (!iso)              return 'Any date';
  if (iso === todayISO)    return 'Today';
  if (iso === tomorrowISO) return 'Tomorrow';
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const TIME_OPTIONS = [
  'Any time','6:00 AM','6:30 AM','7:00 AM','7:30 AM','8:00 AM','8:30 AM',
  '9:00 AM','9:30 AM','10:00 AM','11:00 AM','12:00 PM',
  '1:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','5:30 PM',
  '6:00 PM','7:00 PM','8:00 PM',
];

export default function FindRidePage() {
  const toast = useToast();

  // ── Search inputs ────────────────────────────────────────────────────────
  const [from,    setFrom]    = useState('');
  const [fromLat, setFromLat] = useState(null);
  const [fromLng, setFromLng] = useState(null);
  const [to,      setTo]      = useState('');
  const [toLat,   setToLat]   = useState(null);
  const [toLng,   setToLng]   = useState(null);
  const [date,    setDate]    = useState(todayISO);
  const [time,    setTime]    = useState('Any time');

  // ── User GPS ─────────────────────────────────────────────────────────────
  const [userLat,       setUserLat]       = useState(null);
  const [userLng,       setUserLng]       = useState(null);
  const [locating,      setLocating]      = useState(false);
  const [locationLabel, setLocationLabel] = useState(null); // "Near you"

  // ── Results ───────────────────────────────────────────────────────────────
  const [activeFilter, setActiveFilter] = useState('All');
  const [searched,     setSearched]     = useState(false);
  const [loading,      setLoading]      = useState(false);
  const [results,      setResults]      = useState([]);
  const [showingAll,   setShowingAll]   = useState(false);

  // ── Modals ────────────────────────────────────────────────────────────────
  const [bookingRide, setBookingRide] = useState(null);
  const [detailsRide, setDetailsRide] = useState(null);

  // ── Try to get user GPS quietly on mount ─────────────────────────────────
  useEffect(() => {
    getUserLocation().then(loc => {
      if (loc) { setUserLat(loc.lat); setUserLng(loc.lng); }
    });
  }, []);

  // ── Manual "Use my location" button ──────────────────────────────────────
  const handleUseLocation = async () => {
    setLocating(true);
    const loc = await getUserLocation();
    setLocating(false);
    if (!loc) { toast('Could not get your location. Please allow location access.', 'error'); return; }
    setUserLat(loc.lat);
    setUserLng(loc.lng);
    setFromLat(loc.lat);
    setFromLng(loc.lng);
    setFrom('Near my location');
    setLocationLabel('Near you');
    toast('Location set — rides will be sorted by distance', 'success');
  };

  // ── Swap from/to ──────────────────────────────────────────────────────────
  const swapLocations = () => {
    setFrom(to);    setFromLat(toLat);  setFromLng(toLng);
    setTo(from);    setToLat(fromLat); setToLng(fromLng);
  };

  // ── Search ────────────────────────────────────────────────────────────────
  const handleSearch = async () => {
    if (!from || !to) { toast('Please enter pickup and destination', 'error'); return; }
    setLoading(true);
    setSearched(false);
    setShowingAll(false);
    setActiveFilter('All');
    try {
      const data = await searchRides({
        from, to,
        fromLat, fromLng,
        toLat, toLng,
        date: date || null,
        sortBy: 'distance',
        radiusKm: 15,
        userLat, userLng,
      });
      setResults(data);
    } catch (err) {
      toast(err.message || 'Search failed', 'error');
      setResults([]);
    } finally {
      setLoading(false);
      setSearched(true);
    }
  };

  // ── Browse all — sorted by user GPS proximity ─────────────────────────────
  const handleShowAll = async () => {
    setLoading(true);
    setSearched(false);
    setShowingAll(true);
    setActiveFilter('All');

    // Try to get GPS if we don't have it yet
    let uLat = userLat, uLng = userLng;
    if (!uLat) {
      const loc = await getUserLocation();
      if (loc) { uLat = loc.lat; uLng = loc.lng; setUserLat(uLat); setUserLng(uLng); }
    }

    try {
      const data = await searchRides({
        sortBy: 'distance',
        userLat: uLat,
        userLng: uLng,
      });
      setResults(data);
    } catch (err) {
      toast(err.message || 'Could not load rides', 'error');
      setResults([]);
    } finally {
      setLoading(false);
      setSearched(true);
    }
  };

  const clearResults = () => {
    setSearched(false);
    setShowingAll(false);
    setResults([]);
    setActiveFilter('All');
  };

  // ── Filter + sort client-side ─────────────────────────────────────────────
  const filteredResults = results
    .filter(r => {
      if (activeFilter === 'Women Only')    return r.preference === 'women-only';
      if (activeFilter === 'Verified Only') return r.driver?.is_verified === true;
      return true;
    })
    .sort((a, b) => {
      if (activeFilter === 'Cheapest') {
        return (a.price_per_seat ?? 0) - (b.price_per_seat ?? 0);
      }
      if (activeFilter === 'Earliest') {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return (a.time ?? '').localeCompare(b.time ?? '');
      }
      if (activeFilter === 'Nearest') {
        // Push null-distance rides to the end
        if (a._distanceKm !== null && b._distanceKm === null) return -1;
        if (a._distanceKm === null && b._distanceKm !== null) return  1;
        if (a._distanceKm !== null && b._distanceKm !== null) return a._distanceKm - b._distanceKm;
        return 0;
      }
      // 'All' — keep the order searchRides already gave us (distance-first)
      return 0;
    });

  const hasLocation = !!userLat && !!userLng;
  const hasSearchCoords = !!fromLat || !!toLat;

  return (
    <div className="min-h-screen bg-surface-50 pt-20 pb-28 sm:pb-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">

        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="text-center mb-8 pt-4"
        >
          <h1 className="text-3xl sm:text-4xl font-black text-surface-950 mb-2">Find a Ride</h1>
          <p className="text-surface-500">
            {hasLocation
              ? <span className="inline-flex items-center gap-1 text-brand-600 font-medium"><MapPin size={13} /> Sorted by distance from you</span>
              : 'Search verified rides on your route'}
          </p>
        </motion.div>

        {/* Search card */}
        <motion.div
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="bg-white rounded-3xl p-6 card-shadow border border-surface-100 mb-6"
        >

          {/* From / To */}
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <div className="flex flex-1 gap-2 items-end">
              <LocationInput
                label="From"
                value={from}
                onChange={v => { setFrom(v); if (!v) { setFromLat(null); setFromLng(null); } }}
                onSelect={({ label, lat, lng }) => { setFrom(label); setFromLat(lat); setFromLng(lng); setLocationLabel(null); }}
                placeholder="Pickup location"
              />
              <motion.button
                onClick={swapLocations}
                whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9, rotate: 180 }}
                transition={{ type: 'spring', stiffness: 400, damping: 18 }}
                className="mb-0.5 w-10 h-10 rounded-xl bg-brand-50 hover:bg-brand-100 border border-brand-100
                           flex items-center justify-center text-brand-600 flex-shrink-0 transition-colors"
                aria-label="Swap locations"
              >
                <ArrowRight size={16} />
              </motion.button>
              <LocationInput
                label="To"
                value={to}
                onChange={v => { setTo(v); if (!v) { setToLat(null); setToLng(null); } }}
                onSelect={({ label, lat, lng }) => { setTo(label); setToLat(lat); setToLng(lng); }}
                placeholder="Destination"
              />
            </div>
          </div>

          {/* Use my location */}
          <button
            type="button"
            onClick={handleUseLocation}
            disabled={locating}
            className="flex items-center gap-2 text-xs font-semibold text-brand-600 hover:text-brand-700
                       transition-colors mb-4 disabled:opacity-50"
          >
            <Locate size={13} className={locating ? 'animate-spin' : ''} />
            {locating ? 'Getting location…' : locationLabel ? `✓ ${locationLabel}` : 'Use my current location as pickup'}
          </button>

          {/* Date + Time */}
          <div className="flex flex-col sm:flex-row gap-3 mb-5">
            <div className="flex-1 min-w-0">
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">Date</label>
              <div className="flex gap-2 mb-2">
                {[{ label: 'Today', iso: todayISO }, { label: 'Tomorrow', iso: tomorrowISO }, { label: 'Any', iso: '' }].map(({ label, iso }) => (
                  <button key={label} type="button" onClick={() => setDate(iso)}
                    className={`px-3 py-1 rounded-xl text-xs font-bold border transition-all duration-150 ${
                      date === iso
                        ? 'bg-brand-600 text-white border-brand-600'
                        : 'bg-surface-50 text-surface-500 border-surface-200 hover:border-brand-300 hover:text-brand-700'
                    }`}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Calendar size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-500 pointer-events-none" />
                <input type="date" min={todayISO} max={maxDate} value={date}
                  onChange={e => setDate(e.target.value)}
                  className="w-full pl-9 pr-4 py-3 rounded-2xl bg-surface-50 border border-surface-100
                             text-surface-900 font-semibold text-sm cursor-pointer
                             focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-300 transition-all" />
              </div>
              {date && <p className="text-xs text-brand-600 font-semibold mt-1 pl-1">{toDisplayDate(date)}</p>}
            </div>

            <div className="flex-1 min-w-0">
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">Time</label>
              <div className="relative mt-[30px]">
                <Clock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-500 pointer-events-none" />
                <select value={time} onChange={e => setTime(e.target.value)}
                  className="w-full pl-9 pr-8 py-3 rounded-2xl bg-surface-50 border border-surface-100
                             text-surface-900 font-semibold text-sm appearance-none cursor-pointer
                             focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-300 transition-all">
                  {TIME_OPTIONS.map(o => <option key={o}>{o}</option>)}
                </select>
                <ChevronDown size={14} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-surface-400 pointer-events-none" />
              </div>
            </div>
          </div>

          <Button fullWidth size="lg" onClick={handleSearch} loading={loading} icon={<Search size={18} />}>
            Search Rides
          </Button>

          <button onClick={handleShowAll} disabled={loading}
            className="w-full mt-3 py-2.5 text-sm font-semibold text-brand-600 hover:text-brand-700
                       transition-colors disabled:opacity-40 flex items-center justify-center gap-1.5">
            <MapPin size={13} />
            {hasLocation ? 'Browse all rides near me' : 'Browse all available rides'}
            <span className="text-surface-400">→</span>
          </button>
        </motion.div>

        {/* Loading skeletons */}
        <AnimatePresence>
          {loading && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4">
              {[1, 2, 3].map(i => (
                <motion.div key={i} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }}>
                  <RideCardSkeleton />
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Results */}
        <AnimatePresence>
          {searched && !loading && (
            <motion.div
              initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            >
              {/* Results header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-bold text-surface-900">
                    {filteredResults.length} ride{filteredResults.length !== 1 ? 's' : ''} found
                  </p>
                  {showingAll
                    ? <span className="text-surface-400 text-sm">
                        {hasLocation ? '· Sorted by distance from you' : '· All available rides'}
                      </span>
                    : <span className="text-surface-400 text-sm">
                        · {from} → {to}
                        {date ? ` · ${toDisplayDate(date)}` : ''}
                        {hasSearchCoords ? ' · Sorted by proximity' : ''}
                      </span>
                  }
                  <button onClick={clearResults}
                    className="text-xs text-surface-500 font-semibold hover:text-brand-600 transition-colors
                               bg-surface-100 hover:bg-brand-50 px-2.5 py-1 rounded-full border border-surface-200
                               flex items-center gap-1">
                    <X size={10} /> Clear
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal size={15} className="text-surface-400" />
                  <span className="text-xs text-surface-400 font-medium">Filter</span>
                </div>
              </div>

              {/* Filter chips */}
              <div className="flex gap-2 mb-5 overflow-x-auto no-scrollbar pb-1">
                {FILTERS.map(f => (
                  <motion.button key={f.key} onClick={() => setActiveFilter(f.key)}
                    whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
                    className={`flex-shrink-0 px-4 py-2 rounded-full text-sm font-semibold
                      transition-all duration-200 border
                      ${activeFilter === f.key
                        ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                        : 'bg-white text-surface-600 border-surface-200 hover:border-brand-200 hover:text-brand-600'
                      }`}>
                    {f.label}
                  </motion.button>
                ))}
              </div>

              {/* Sorting context hint */}
              {(hasSearchCoords || (showingAll && hasLocation)) && activeFilter === 'All' && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  className="flex items-center gap-2 text-xs text-brand-600 font-medium mb-4
                             bg-brand-50 border border-brand-100 px-4 py-2.5 rounded-2xl">
                  <MapPin size={13} />
                  Rides are sorted by distance — closest pickup point first
                </motion.div>
              )}

              {/* Ride cards */}
              {filteredResults.length > 0 ? (
                <div className="space-y-4">
                  {filteredResults.map((ride, i) => (
                    <RideCard
                      key={ride.id}
                      ride={ride}
                      animIndex={i}
                      onRequest={() => setBookingRide(ride)}
                      onDetails={() => setDetailsRide(ride)}
                    />
                  ))}
                </div>
              ) : (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                  className="bg-white rounded-3xl p-12 text-center card-shadow border border-surface-100"
                >
                  <div className="text-5xl mb-4">🚗</div>
                  <h3 className="text-xl font-bold text-surface-900 mb-2">No rides found</h3>
                  <p className="text-surface-500 text-sm mb-6">
                    {showingAll
                      ? 'No rides available right now. Check back soon!'
                      : 'Try a wider search area or browse all available rides.'}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3 justify-center">
                    {activeFilter !== 'All' && (
                      <Button variant="secondary" onClick={() => setActiveFilter('All')}>Clear Filter</Button>
                    )}
                    {!showingAll && <Button onClick={handleShowAll}>Browse All Rides</Button>}
                  </div>
                </motion.div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Pre-search empty state */}
        {!searched && !loading && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}
            className="text-center py-16"
          >
            <div className="w-20 h-20 rounded-3xl bg-brand-50 mx-auto mb-4 flex items-center justify-center">
              <Search size={32} className="text-brand-300" />
            </div>
            <p className="text-surface-500 font-medium mb-4">Search for rides to get started</p>
            <button onClick={handleShowAll}
              className="text-sm font-semibold text-brand-600 hover:text-brand-700 transition-colors
                         bg-brand-50 border border-brand-100 px-5 py-2.5 rounded-2xl inline-flex items-center gap-2">
              <MapPin size={14} />
              {hasLocation ? 'Browse rides near me →' : 'Browse all available rides →'}
            </button>
          </motion.div>
        )}
      </div>

      {/* Modals */}
      <RideDetailsModal
        ride={detailsRide}
        open={!!detailsRide}
        onClose={() => setDetailsRide(null)}
        onRequest={() => { setBookingRide(detailsRide); setDetailsRide(null); }}
      />
      <BookingModal
        ride={bookingRide}
        open={!!bookingRide}
        onClose={() => setBookingRide(null)}
      />
    </div>
  );
}
