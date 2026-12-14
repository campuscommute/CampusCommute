import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { useLocation, useRoutes } from 'react-router-dom';
import Navbar from './components/layout/Navbar';
import BottomNav from './components/layout/BottomNav';
import AuthModal from './components/auth/AuthModal';
import { useAuth } from './context/AuthContext';
import { supabase } from './lib/supabase';
import LandingPage from './pages/LandingPage';
import FindRidePage from './pages/FindRidePage';
import OfferRidePage from './pages/OfferRidePage';
import FeaturesPage from './pages/FeaturesPage';
import LiveRidePage from './pages/LiveRidePage';
import VerificationPage from './pages/VerificationPage';
import DashboardPage from './pages/DashboardPage';
import MyRidesPage from './pages/MyRidesPage';
import ProfilePage from './pages/ProfilePage';
import AdminPage from './pages/AdminPage';
import SafetyPage from './pages/SafetyPage';
import HowItWorksPage from './pages/HowItWorksPage';
import WomenOnlyPage from './pages/WomenOnlyPage';
import MessagesPage from './pages/MessagesPage';
import SupportPage from './pages/SupportPage';
import TrackingPage from './pages/TrackingPage';

// ─── Pages that hide the top navbar ─────────────────────────────────────────
const FULLSCREEN_PAGES = ['/live-ride', '/track'];

// ─── Route guard: requires auth, shows modal if not logged in ────────────────
function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const [authOpen, setAuthOpen] = useState(true);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-50 flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-brand-200 border-t-brand-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
        <div className="min-h-screen flex flex-col items-center justify-center px-4 text-center select-none pointer-events-none opacity-40">
          <div className="text-5xl mb-4">🔒</div>
          <p className="text-xl font-black text-surface-900">Sign in to continue</p>
          <p className="text-surface-400 text-sm mt-2">You need an account to access this page.</p>
        </div>
        <AuthModal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          defaultTab="login"
          onSuccess={() => setAuthOpen(false)}
        />
      </>
    );
  }

  return children;
}

// ─── Page transition wrapper ─────────────────────────────────────────────────
function PageWrapper({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

// ─── All routes ───────────────────────────────────────────────────────────────
function AppRoutes() {
  return useRoutes([
    // Public
    { path: '/',            element: <PageWrapper><LandingPage /></PageWrapper> },
    { path: '/find-ride',   element: <PageWrapper><FindRidePage /></PageWrapper> },
    { path: '/offer-ride',  element: <PageWrapper><ProtectedRoute><OfferRidePage /></ProtectedRoute></PageWrapper> },
    { path: '/features',    element: <PageWrapper><FeaturesPage /></PageWrapper> },
    { path: '/safety',      element: <PageWrapper><SafetyPage /></PageWrapper> },
    { path: '/how-it-works',element: <PageWrapper><HowItWorksPage /></PageWrapper> },
    { path: '/live-ride',   element: <PageWrapper><LiveRidePage /></PageWrapper> },
    { path: '/women-only',  element: <PageWrapper><WomenOnlyPage /></PageWrapper> },

    // Protected — require auth
    {
      path: '/dashboard',
      element: <PageWrapper><ProtectedRoute><DashboardPage /></ProtectedRoute></PageWrapper>,
    },
    {
      path: '/my-rides',
      element: <PageWrapper><ProtectedRoute><MyRidesPage /></ProtectedRoute></PageWrapper>,
    },
    {
      path: '/profile',
      element: <PageWrapper><ProtectedRoute><ProfilePage /></ProtectedRoute></PageWrapper>,
    },
    {
      path: '/messages',
      element: <PageWrapper><ProtectedRoute><MessagesPage /></ProtectedRoute></PageWrapper>,
    },
    {
      path: '/verification',
      element: <PageWrapper><ProtectedRoute><VerificationPage /></ProtectedRoute></PageWrapper>,
    },

    // Admin — /admin URL redirects to home; admin panel opens as overlay from Navbar
    {
      path: '/admin',
      element: <PageWrapper><LandingPage /></PageWrapper>,
    },
    // Support (public — anyone can submit)
    {
      path: '/support',
      element: <PageWrapper><SupportPage /></PageWrapper>,
    },
    // Public live tracking — no login needed, anyone with the link can view
    {
      path: '/track/:token',
      element: <TrackingPage />,
    },

    // Catch-all
    { path: '*', element: <PageWrapper><LandingPage /></PageWrapper> },
  ]);
}

// ─── Root app ─────────────────────────────────────────────────────────────────
export default function App() {
  const location     = useLocation();
  const { isAdmin }  = useAuth();
  const isFullscreen = FULLSCREEN_PAGES.some(p => location.pathname.startsWith(p));

  const [adminOpen, setAdminOpen] = useState(false);

  return (
    <div className="min-h-screen">
      {!isFullscreen && (
        <Navbar onOpenAdmin={isAdmin ? () => setAdminOpen(true) : null} />
      )}

      <AnimatePresence mode="wait" initial={false}>
        <AppRoutes key={location.pathname} />
      </AnimatePresence>

      {!isFullscreen && <BottomNav onOpenAdmin={isAdmin ? () => setAdminOpen(true) : null} />}

      {/* Admin panel — full-screen overlay, no URL change */}
      <AnimatePresence>
        {adminOpen && isAdmin && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[200] bg-surface-50 overflow-y-auto"
          >
            {/* Close button */}
            <button
              onClick={() => setAdminOpen(false)}
              className="fixed top-4 right-4 z-[201] w-10 h-10 bg-white rounded-2xl shadow-lg
                         flex items-center justify-center text-surface-500 hover:text-surface-900
                         border border-surface-100 transition-colors"
            >
              ✕
            </button>
            <AdminPage />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
