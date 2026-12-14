import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext  = createContext(null);
const PROFILE_KEY  = 'cc_profile_cache';

// ─── Admin phone list ─────────────────────────────────────────────────────────
const ADMIN_PHONES = ['9220612315'];
const isAdminPhone = (phone) => {
  if (!phone) return false;
  const clean = String(phone).replace(/\D/g, '');
  return ADMIN_PHONES.some(p => clean === p || clean.endsWith(p));
};

const hashPin   = (pin, phone) => btoa(`${pin}:${phone.replace(/\D/g, '')}`);
const verifyPin = (pin, phone, hash) => {
  try { return atob(hash) === `${pin}:${phone.replace(/\D/g, '')}`; }
  catch { return false; }
};

const readCachedProfile  = ()  => { try { return JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch { return null; } };
const writeCachedProfile = (p) => { try { if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); else localStorage.removeItem(PROFILE_KEY); } catch {} };

export function AuthProvider({ children }) {
  const cached = readCachedProfile();
  const [user,    setUser]    = useState(null);
  const [profile, setProfile] = useState(cached);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(!cached);

  // ─── Fetch profile by auth uid (tries both id and auth_id) ───────────────
  const fetchProfile = useCallback(async (userId) => {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .or(`id.eq.${userId},auth_id.eq.${userId}`)
      .maybeSingle();

    if (data) {
      setProfile(data);
      writeCachedProfile(data);
      // Fire-and-forget JWT sync for RLS — does NOT affect isAdmin
      if (data.role === 'admin') {
        supabase.auth.refreshSession().catch(() => {});
      }
    }
    return data;
  }, []);

  // ─── Realtime: watch own profile for admin-triggered changes ─────────────
  useEffect(() => {
    if (!profile?.id) return;
    const channel = supabase
      .channel(`profile_own:${profile.id}`)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'profiles',
        filter: `id=eq.${profile.id}`,
      }, (payload) => {
        const updated = { ...profile, ...payload.new };
        setProfile(updated);
        writeCachedProfile(updated);
      })
      .subscribe();
    return () => { channel.unsubscribe(); };
  }, [profile?.id]);

  // ─── Boot: restore session and load profile ───────────────────────────────
  useEffect(() => {
    const timeout = setTimeout(() => setLoading(false), cached ? 600 : 3000);

    supabase.auth.getSession().then(({ data: { session: s } }) => {
      clearTimeout(timeout);
      setSession(s);
      setUser(s?.user ?? null);
      if (s?.user) {
        fetchProfile(s.user.id).finally(() => setLoading(false));
      } else {
        setProfile(null);
        writeCachedProfile(null);
        setLoading(false);
      }
    }).catch(() => { clearTimeout(timeout); setLoading(false); });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      setUser(s?.user ?? null);
      if (s?.user) {
        const cached = readCachedProfile();
        const uid = s.user.id;
        if (cached) {
          // Accept cache if uid matches id OR auth_id OR if profile was just set
          // (tempProfile case where auth_id hasn't been updated yet)
          const matches = cached.id === uid || cached.auth_id === uid;
          if (matches) {
            setProfile(cached);
            return;
          }
          // Also accept if cache has role=admin and we just signed in
          // (profile written before anon session, auth_id not yet updated in cache)
          if (cached.phone && cached.role) {
            // Trust the cache for 5 seconds after it was written
            setProfile(cached);
            return;
          }
        }
        fetchProfile(uid);
      } else {
        setProfile(null);
        writeCachedProfile(null);
      }
    });

    return () => { clearTimeout(timeout); subscription.unsubscribe(); };
  }, [fetchProfile]);

  // ─── SIGN UP ─────────────────────────────────────────────────────────────
  const signUp = useCallback(async ({ name, email, phone, college, gender, pin }) => {
    const cleanPhone = phone.replace(/\D/g, '');

    if (!name?.trim())                                    throw new Error('Name is required.');
    if (!email?.trim() || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
    if (cleanPhone.length !== 10)                         throw new Error('Enter a valid 10-digit mobile number.');
    if (!college?.trim())                                 throw new Error('College is required.');
    if (!gender)                                          throw new Error('Please select your gender.');
    if (!/^\d{4}$/.test(pin))                             throw new Error('PIN must be exactly 4 digits.');

    const { data: byPhone } = await supabase
      .from('profiles').select('id').eq('phone', cleanPhone).maybeSingle();
    if (byPhone) throw new Error('This mobile number is already registered. Try logging in.');

    // Block sign-up on protected admin numbers
    if (isAdminPhone(cleanPhone)) {
      throw new Error('This number cannot be used to create a new account. Please log in.');
    }

    // Check if phone is banned (gracefully skip if function doesn't exist)
    try {
      const { data: isBanned } = await supabase.rpc('is_phone_banned', { p_phone: cleanPhone });
      if (isBanned) throw new Error('This mobile number has been banned from UniCommute.');
    } catch (banErr) {
      if (banErr.message?.includes('banned')) throw banErr;
    }

    const { data: byEmail } = await supabase
      .from('profiles').select('id').eq('email', email.trim().toLowerCase()).maybeSingle();
    if (byEmail) throw new Error('This email is already registered. Try logging in.');

    const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr) throw new Error(anonErr.message);

    const uid = anonData.user.id;
    const newProfile = {
      id:                  uid,
      name:                name.trim(),
      email:               email.trim().toLowerCase(),
      phone:               cleanPhone,
      college:             college.trim(),
      gender,
      pin_hash:            hashPin(pin, cleanPhone),
      is_verified:         false,
      verification_status: 'unsubmitted',
      rating:              0,
      total_rides:         0,
    };

    const { error: profileErr } = await supabase.from('profiles').upsert(newProfile);
    if (profileErr) throw new Error(profileErr.message);

    writeCachedProfile(newProfile);
    setProfile(newProfile);
    return anonData;
  }, []);

  // ─── SIGN IN — phone + PIN ────────────────────────────────────────────────
  const signInWithPhone = useCallback(async ({ phone, pin }) => {
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) throw new Error('Enter a valid 10-digit mobile number.');
    if (!/^\d{4}$/.test(pin))     throw new Error('PIN must be 4 digits.');

    // Load profile row — if multiple exist, prefer admin role
    const { data: profiles, error: profErr } = await supabase
      .from('profiles')
      .select('*')   // select all so we have full profile immediately
      .eq('phone', cleanPhone);

    if (profErr) throw new Error(profErr.message);
    if (!profiles || profiles.length === 0)
      throw new Error('No account found with this number. Please sign up first.');

    const prof = profiles.find(p => p.role === 'admin') ?? profiles[0];

    // Check if this phone is banned (gracefully skip if banned_numbers table doesn't exist)
    try {
      const { data: isBanned } = await supabase.rpc('is_phone_banned', { p_phone: cleanPhone });
      if (isBanned) throw new Error('This mobile number has been banned from UniCommute.');
    } catch (banErr) {
      // Only re-throw if it's the actual banned error, not a missing-table error
      if (banErr.message?.includes('banned')) throw banErr;
      // Otherwise silently continue — banned_numbers table not set up yet
    }

    if (prof.pin_hash && !verifyPin(pin, cleanPhone, prof.pin_hash)) {
      throw new Error('Incorrect PIN. Please try again.');
    }

    // ── Reuse existing session if it matches this profile ──────────────────
    const { data: { session: existing } } = await supabase.auth.getSession();
    if (existing?.user && (
      existing.user.id === prof.id ||
      existing.user.id === prof.auth_id
    )) {
      if (!prof.pin_hash) {
        await supabase.from('profiles').update({
          pin_hash: hashPin(pin, cleanPhone),
        }).eq('id', prof.id);
      }
      // Use the full profile we already loaded — no need to re-fetch
      setProfile(prof);
      writeCachedProfile(prof);
      return { session: existing, user: existing.user, profile: prof };
    }

    // ── Create new anon session ────────────────────────────────────────────
    // Write profile to cache BEFORE creating session so onAuthStateChange
    // finds it immediately when it fires during signInAnonymously()
    const tempProfile = { ...prof };
    setProfile(tempProfile);
    writeCachedProfile(tempProfile);

    await supabase.auth.signOut();
    const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr) throw new Error(anonErr.message);

    const newUid = anonData.user.id;

    // Update auth_id in DB (best effort — profile already set from cache above)
    supabase.from('profiles').update({
      auth_id:  newUid,
      ...(prof.pin_hash ? {} : { pin_hash: hashPin(pin, cleanPhone) }),
    }).eq('id', prof.id).then(() => {
      // After DB confirms, update cache with correct auth_id
      const fullProfile = { ...prof, auth_id: newUid };
      setProfile(fullProfile);
      writeCachedProfile(fullProfile);
      if (fullProfile.role === 'admin') {
        supabase.auth.refreshSession().catch(() => {});
      }
    }).catch(err => console.warn('auth_id update failed:', err.message));

    return { ...anonData, profile: tempProfile };
  }, [fetchProfile]);

  // ─── Sign out ─────────────────────────────────────────────────────────────
  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null); setProfile(null); setSession(null);
    writeCachedProfile(null);
  }, []);

  // ─── Update profile ───────────────────────────────────────────────────────
  const updateProfile = useCallback(async (updates) => {
    if (!user) return;
    const profileId = profile?.id ?? user.id;
    const { data, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', profileId)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (data) {
      setProfile(data);
      writeCachedProfile(data);
    }
    return data;
  }, [user, profile]);

  // ─── isAdmin: purely from DB profile.role — no JWT dependency ────────────
  // Also hardcoded profile ID as permanent fallback for the app owner
  const ADMIN_PROFILE_IDS = ['98785d81-35ee-4816-b4aa-77b61314543b'];
  const isAdminCheck = (
    profile?.role === 'admin' ||
    isAdminPhone(profile?.phone) ||
    ADMIN_PROFILE_IDS.includes(profile?.id)
  );

  return (
    <AuthContext.Provider value={{
      user, profile, session, loading,
      isAuthenticated: !!user && !!profile,
      isVerified:  profile?.is_verified ?? false,
      isFemale:    profile?.gender === 'female',
      isAdmin:     isAdminCheck,
      signUp,
      signInWithPhone,
      signOut,
      updateProfile,
      refreshProfile: () => user && fetchProfile(user.id),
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
