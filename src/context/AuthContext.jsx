import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// ─────────────────────────────────────────────────────────────────────────────
//  UniCommute Auth Context
//  Strategy:
//  - On sign-in: load full profile by phone, store phone in localStorage
//  - On refresh: re-fetch profile by phone (reliable, no session-uid race)
//  - isAdmin: purely from profile.role, phone, or hardcoded profile ID
// ─────────────────────────────────────────────────────────────────────────────

const AuthContext = createContext(null);

const PROFILE_KEY = 'uc_profile';  // cached profile JSON
const PHONE_KEY   = 'uc_phone';    // cached phone for refresh lookups

// ─── Admin config ─────────────────────────────────────────────────────────────
const ADMIN_PHONES      = ['9220612315'];
const ADMIN_PROFILE_IDS = ['98785d81-35ee-4816-b4aa-77b61314543b'];

const isAdminPhone = (phone) => {
  if (!phone) return false;
  const c = String(phone).replace(/\D/g, '');
  return ADMIN_PHONES.some(p => c === p || c.endsWith(p));
};

// ─── PIN helpers ──────────────────────────────────────────────────────────────
const hashPin   = (pin, phone) => btoa(`${pin}:${phone.replace(/\D/g,'')}`);
const verifyPin = (pin, phone, hash) => {
  try { return atob(hash) === `${pin}:${phone.replace(/\D/g,'')}`; }
  catch { return false; }
};

// ─── Storage helpers ──────────────────────────────────────────────────────────
const getCache    = (key)      => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const setCache    = (key, val) => { try { if (val != null) localStorage.setItem(key, JSON.stringify(val)); else localStorage.removeItem(key); } catch {} };
const getPhone    = ()         => { try { return localStorage.getItem(PHONE_KEY) ?? null; } catch { return null; } };
const setPhone    = (p)        => { try { if (p) localStorage.setItem(PHONE_KEY, p); else localStorage.removeItem(PHONE_KEY); } catch {} };

// ─── Load profile by phone (most reliable — immune to session-uid races) ──────
async function loadProfileByPhone(phone) {
  if (!phone) return null;
  const clean = String(phone).replace(/\D/g, '');
  if (clean.length < 10) return null;
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('phone', clean);
  if (!data || data.length === 0) return null;
  return data.find(r => r.role === 'admin') ?? data[0];
}

// ─── Load profile by uid (fallback) ──────────────────────────────────────────
async function loadProfileByUid(uid) {
  if (!uid) return null;
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .or(`id.eq.${uid},auth_id.eq.${uid}`)
    .maybeSingle();
  return data ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [profile, setProfile] = useState(() => getCache(PROFILE_KEY));
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  // ─── Set profile helper ───────────────────────────────────────────────────
  const applyProfile = useCallback((p) => {
    setProfile(p);
    setCache(PROFILE_KEY, p);
    if (p?.phone) setPhone(p.phone);
  }, []);

  // ─── Realtime: watch own profile row ─────────────────────────────────────
  useEffect(() => {
    if (!profile?.id) return;
    const ch = supabase
      .channel(`uc_profile:${profile.id}`)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'profiles',
        filter: `id=eq.${profile.id}`,
      }, ({ new: row }) => applyProfile({ ...profile, ...row }))
      .subscribe();
    return () => { ch.unsubscribe(); };
  }, [profile?.id, applyProfile]);

  // ─── Boot: restore session + fetch fresh profile ─────────────────────────
  useEffect(() => {
    let mounted = true;

    const boot = async () => {
      try {
        const { data: { session: s } } = await supabase.auth.getSession();
        if (!mounted) return;

        setSession(s);
        setUser(s?.user ?? null);

        if (!s?.user) {
          applyProfile(null);
          setPhone(null);
          setLoading(false);
          return;
        }

        // Try phone first (never stale), then uid fallback
        const cachedPhone = getPhone();
        let p = cachedPhone ? await loadProfileByPhone(cachedPhone) : null;
        if (!p) p = await loadProfileByUid(s.user.id);

        if (!mounted) return;

        if (p) {
          applyProfile(p);
          // Sync auth_id silently if needed
          if (p.auth_id !== s.user.id) {
            supabase.from('profiles')
              .update({ auth_id: s.user.id })
              .eq('id', p.id)
              .then(() => applyProfile({ ...p, auth_id: s.user.id }))
              .catch(() => {});
          }
        } else {
          // No profile found — clear everything
          applyProfile(null);
          setPhone(null);
        }
      } catch (err) {
        console.error('[Auth] Boot error:', err);
        // Show cached profile rather than blank
        const c = getCache(PROFILE_KEY);
        if (c && mounted) setProfile(c);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    boot();

    // onAuthStateChange only handles sign-out
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') {
        setSession(null);
        setUser(null);
        applyProfile(null);
        setPhone(null);
      } else if (s) {
        setSession(s);
        setUser(s.user ?? null);
      }
    });

    return () => { mounted = false; subscription.unsubscribe(); };
  }, [applyProfile]);

  // ─── SIGN UP ─────────────────────────────────────────────────────────────
  const signUp = useCallback(async ({ name, email, phone, college, gender, pin }) => {
    const clean = phone.replace(/\D/g, '');

    if (!name?.trim())                                    throw new Error('Name is required.');
    if (!email?.trim() || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
    if (clean.length !== 10)                              throw new Error('Enter a valid 10-digit mobile number.');
    if (!college?.trim())                                 throw new Error('College is required.');
    if (!gender)                                          throw new Error('Please select your gender.');
    if (!/^\d{4}$/.test(pin))                             throw new Error('PIN must be exactly 4 digits.');

    // Block admin phone from new registrations
    if (isAdminPhone(clean)) {
      throw new Error('This number is reserved. Please use the Log In tab.');
    }

    const { data: existing } = await supabase
      .from('profiles').select('id').eq('phone', clean).maybeSingle();
    if (existing) throw new Error('This number is already registered. Please log in.');

    // Ban check (graceful if table missing)
    try {
      const { data: banned } = await supabase.rpc('is_phone_banned', { p_phone: clean });
      if (banned) throw new Error('This number has been banned from UniCommute.');
    } catch (e) { if (e.message?.includes('banned')) throw e; }

    const { data: byEmail } = await supabase
      .from('profiles').select('id').eq('email', email.trim().toLowerCase()).maybeSingle();
    if (byEmail) throw new Error('This email is already registered. Please log in.');

    const { data: anon, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr) throw new Error(anonErr.message);

    const newProfile = {
      id:                  anon.user.id,
      name:                name.trim(),
      email:               email.trim().toLowerCase(),
      phone:               clean,
      college:             college.trim(),
      gender,
      pin_hash:            hashPin(pin, clean),
      is_verified:         false,
      verification_status: 'unsubmitted',
      rating:              0,
      total_rides:         0,
    };

    const { error: profErr } = await supabase.from('profiles').upsert(newProfile);
    if (profErr) throw new Error(profErr.message);

    applyProfile(newProfile);
    return anon;
  }, [applyProfile]);

  // ─── SIGN IN ──────────────────────────────────────────────────────────────
  const signInWithPhone = useCallback(async ({ phone, pin }) => {
    const clean = phone.replace(/\D/g, '');
    if (clean.length !== 10) throw new Error('Enter a valid 10-digit mobile number.');
    if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits.');

    // Load all profiles for this phone
    const { data: rows, error } = await supabase
      .from('profiles').select('*').eq('phone', clean);

    if (error) throw new Error(error.message);
    if (!rows || rows.length === 0)
      throw new Error('No account found with this number. Please sign up first.');

    // Admin row takes priority
    const prof = rows.find(r => r.role === 'admin') ?? rows[0];

    // Ban check (graceful)
    try {
      const { data: banned } = await supabase.rpc('is_phone_banned', { p_phone: clean });
      if (banned) throw new Error('This number has been banned from UniCommute.');
    } catch (e) { if (e.message?.includes('banned')) throw e; }

    if (prof.pin_hash && !verifyPin(pin, clean, prof.pin_hash)) {
      throw new Error('Incorrect PIN. Please try again.');
    }

    // Store profile + phone immediately
    applyProfile(prof);

    // Reuse existing session if compatible
    const { data: { session: existing } } = await supabase.auth.getSession();
    if (existing?.user && (existing.user.id === prof.id || existing.user.id === prof.auth_id)) {
      if (!prof.pin_hash) {
        await supabase.from('profiles').update({ pin_hash: hashPin(pin, clean) }).eq('id', prof.id);
      }
      return { session: existing, user: existing.user, profile: prof };
    }

    // New session — sign out first to clear any ghost anon session
    await supabase.auth.signOut();
    const { data: anon, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr) throw new Error(anonErr.message);

    // IMPORTANT: immediately link the new session to the existing profile
    // This prevents the new anon UID from creating a ghost profile row
    const { error: linkErr } = await supabase.from('profiles').update({
      auth_id:  anon.user.id,
      ...(prof.pin_hash ? {} : { pin_hash: hashPin(pin, clean) }),
    }).eq('id', prof.id);

    if (!linkErr) {
      applyProfile({ ...prof, auth_id: anon.user.id });
    }

    return { ...anon, profile: prof };
  }, [applyProfile]);

  // ─── Sign out ─────────────────────────────────────────────────────────────
  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null); setSession(null);
    applyProfile(null);
    setPhone(null);
  }, [applyProfile]);

  // ─── Update profile ───────────────────────────────────────────────────────
  const updateProfile = useCallback(async (updates) => {
    if (!user) return;
    const id = profile?.id ?? user.id;
    const { data, error } = await supabase
      .from('profiles').update(updates).eq('id', id).select().maybeSingle();
    if (error) throw error;
    if (data) applyProfile(data);
    return data;
  }, [user, profile, applyProfile]);

  // ─── Refresh profile (for external callers) ───────────────────────────────
  const refreshProfile = useCallback(async () => {
    const phone = getPhone();
    const p = phone
      ? await loadProfileByPhone(phone)
      : user ? await loadProfileByUid(user.id) : null;
    if (p) applyProfile(p);
    return p;
  }, [user, applyProfile]);

  // ─── isAdmin ──────────────────────────────────────────────────────────────
  const isAdmin = (
    profile?.role === 'admin' ||
    isAdminPhone(profile?.phone) ||
    ADMIN_PROFILE_IDS.includes(profile?.id)
  );

  return (
    <AuthContext.Provider value={{
      user, profile, session, loading,
      isAuthenticated: !!user && !!profile,
      isVerified:  profile?.is_verified   ?? false,
      isFemale:    profile?.gender        === 'female',
      isAdmin,
      signUp,
      signInWithPhone,
      signOut,
      updateProfile,
      refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
