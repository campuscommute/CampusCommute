import { motion } from 'framer-motion';
import { Car, Home, MessageCircle, MapPin, User, BookOpen, LayoutDashboard } from 'lucide-react';
import { useEffect, useState, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getUnreadCount } from '../../services/messagesService';
import { supabase } from '../../lib/supabase';

const NAV_ITEMS = [
  { href: '/dashboard',  label: 'Home',     icon: Home          },
  { href: '/find-ride',  label: 'Find',     icon: MapPin        },
  { href: '/offer-ride', label: 'Offer',    icon: Car           },
  { href: '/my-rides',   label: 'My Rides', icon: BookOpen      },
  { href: '/messages',   label: 'Messages', icon: MessageCircle },
  { href: '/profile',    label: 'Profile',  icon: User          },
];

const HIDDEN_PATHS = ['/live-ride'];

export default function BottomNav({ onOpenAdmin }) {
  const location = useLocation();
  const { user, profile, isAdmin } = useAuth();

  // ── Unread message count ───────────────────────────────────────────────────
  const [unread,    setUnread]    = useState(0);
  const [newMsgPop, setNewMsgPop] = useState(false);
  const prevUnreadRef             = useRef(0);

  // ── Active/upcoming ride count for My Rides dot ────────────────────────────
  const [rideAlert, setRideAlert] = useState(false); // true = show dot on My Rides

  const profileId = profile?.id ?? user?.id ?? null;

  // ── Fetch unread messages ──────────────────────────────────────────────────
  useEffect(() => {
    if (!profileId) { setUnread(0); return; }

    const fetchCount = () =>
      getUnreadCount(profileId).then(count => {
        // Show pop-up toast only when count increased and not on /messages
        if (count > prevUnreadRef.current && location.pathname !== '/messages') {
          setNewMsgPop(true);
          setTimeout(() => setNewMsgPop(false), 3000);
        }
        prevUnreadRef.current = count;
        setUnread(count);
      }).catch(() => {});

    fetchCount();
    const interval = setInterval(fetchCount, 15000);
    return () => clearInterval(interval);
  }, [profileId]);

  // Clear unread badge immediately when user opens /messages
  useEffect(() => {
    if (location.pathname === '/messages') {
      setUnread(0);
      prevUnreadRef.current = 0;
      setNewMsgPop(false);
    }
  }, [location.pathname]);

  // ── Realtime: listen for new messages so badge updates instantly ───────────
  useEffect(() => {
    if (!profileId) return;
    const channel = supabase
      .channel(`unread_badge:${profileId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'messages',
        filter: `receiver_id=eq.${profileId}`,
      }, () => {
        if (location.pathname !== '/messages') {
          setUnread(c => {
            const next = c + 1;
            prevUnreadRef.current = next;
            setNewMsgPop(true);
            setTimeout(() => setNewMsgPop(false), 3000);
            return next;
          });
        }
      })
      // Listen for read updates — when messages are marked read, clear badge
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'messages',
        filter: `receiver_id=eq.${profileId}`,
      }, (payload) => {
        if (payload.new?.read === true) {
          // Re-fetch actual count rather than decrement (avoids race)
          getUnreadCount(profileId).then(c => {
            setUnread(c);
            prevUnreadRef.current = c;
          }).catch(() => {});
        }
      })
      .subscribe();
    return () => { channel.unsubscribe(); };
  }, [profileId]);

  // ── Check for active/upcoming rides ───────────────────────────────────────
  useEffect(() => {
    if (!profileId) { setRideAlert(false); return; }

    const checkRides = async () => {
      try {
        // Check bookings: confirmed or active as passenger
        const { data: bookings } = await supabase
          .from('bookings')
          .select('id, status')
          .eq('passenger_id', profileId)
          .in('status', ['confirmed', 'active'])
          .limit(1);

        if (bookings?.length) { setRideAlert(true); return; }

        // Check offered rides: active as driver
        const { data: driven } = await supabase
          .from('rides')
          .select('id, status')
          .eq('driver_id', profileId)
          .in('status', ['active', 'upcoming'])
          .limit(1);

        setRideAlert((driven?.length ?? 0) > 0);
      } catch { setRideAlert(false); }
    };

    checkRides();
    const interval = setInterval(checkRides, 30000);
    return () => clearInterval(interval);
  }, [profileId]);

  // Clear ride alert when user is on /my-rides
  useEffect(() => {
    if (location.pathname === '/my-rides') setRideAlert(false);
  }, [location.pathname]);

  if (HIDDEN_PATHS.some(p => location.pathname.startsWith(p))) return null;

  return (
    <>
      {/* New message pop-up */}
      {newMsgPop && (
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.9 }}
          className="sm:hidden fixed bottom-20 left-1/2 -translate-x-1/2 z-50
                     bg-brand-600 text-white text-xs font-bold px-4 py-2.5 rounded-2xl
                     shadow-lg shadow-brand-600/40 flex items-center gap-2 whitespace-nowrap"
        >
          <MessageCircle size={14} />
          New message received!
        </motion.div>
      )}

      <div
        className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-xl border-t border-surface-100"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <nav className="flex items-center justify-around px-0 py-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active     = location.pathname === href || (href === '/dashboard' && location.pathname === '/');
            const isMessages = href === '/messages';
            const isMyRides  = href === '/my-rides';

            return (
              <Link
                key={href}
                to={href}
                className="flex flex-col items-center justify-center gap-0.5 flex-1 min-h-[52px] py-2 px-0.5 rounded-xl transition-colors active:bg-surface-100"
              >
                <div className="relative flex items-center justify-center w-7 h-7">
                  <motion.div
                    animate={{ scale: active ? 1.1 : 1, y: active ? -1 : 0 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                  >
                    <Icon
                      size={20}
                      className={active ? 'text-brand-600' : 'text-surface-400'}
                      strokeWidth={active ? 2.5 : 1.8}
                    />
                  </motion.div>

                  {/* Active page indicator dot */}
                  {active && (
                    <motion.div
                      layoutId="bottomNavDot"
                      className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-brand-600"
                      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                    />
                  )}

                  {/* Unread messages badge */}
                  {isMessages && unread > 0 && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className={`absolute -top-1 -right-1.5 min-w-[15px] h-[15px] px-0.5
                        text-white text-[9px] font-bold rounded-full flex items-center justify-center
                        ${newMsgPop ? 'bg-red-500 shadow-md shadow-red-500/50' : 'bg-brand-600'}`}
                    >
                      {unread > 9 ? '9+' : unread}
                    </motion.span>
                  )}

                  {/* My Rides alert dot — active/upcoming ride */}
                  {isMyRides && rideAlert && !active && (
                    <motion.span
                      initial={{ scale: 0 }}
                      animate={{ scale: [1, 1.3, 1] }}
                      transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                      className="absolute -top-1 -right-1 w-3 h-3 bg-brand-500 rounded-full border-2 border-white"
                    />
                  )}
                </div>

                <span className={`text-[10px] font-semibold leading-none ${
                  active ? 'text-brand-600' : 'text-surface-400'
                }`}>
                  {label}
                </span>
              </Link>
            );
          })}

          {/* Admin button */}
          {isAdmin && onOpenAdmin && (
            <button
              onClick={onOpenAdmin}
              className="flex flex-col items-center justify-center gap-0.5 flex-1 min-h-[52px] py-2 px-0.5 rounded-xl transition-colors active:bg-brand-50"
            >
              <div className="w-7 h-7 flex items-center justify-center">
                <LayoutDashboard size={20} className="text-brand-600" strokeWidth={2} />
              </div>
              <span className="text-[10px] font-semibold leading-none text-brand-600">Admin</span>
            </button>
          )}
        </nav>
      </div>
    </>
  );
}
