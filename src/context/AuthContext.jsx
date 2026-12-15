import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext  = createContext(null);
const PROFILE_KEY  = 'cc_profile_cache';
const PHONE_KEY    = 'cc_phone_cache'; // stores last signed-in phone for reliable re-fetch

const ADMIN_PHONES       = ['9220612315'];
const ADMIN_PROFILE_IDS  = ['98785d81-35ee-4816-b4aa-77b61314543b'];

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
const readCachedPhone    = ()  => { try { return localStorage.getItem(PHONE_KEY) ?? null; } catch { return null; } };
const writeCachedPhone   = (p) => { try { if (p) localStorage.setItem(PHONE_KEY, p); else localStorage.removeItem(PHONE_KEY); } catch {} };

// ─── Fetch profile by phone (most reliable — phone never changes) ────────────
async function fetchProfileByPhone(phone) {
  if (!phone) return null;
  const clean = String(phone).replace(/\D/g, '');
  const { data: rows } = await supabase
    .from('profiles')
    .select('*')
    .eq('phone', clean);
  if (!rows || rows.length === 0) return null;
  // Prefer admin row if duplicates exist
  return rows.find(r => r.role === 'admin') ?? rows[0];
}

export function AuthProvider({ children }) {
  const cached = readCachedProfile();
  const [user,    setUser]    = useState(null);
  const [profile, setProfile] = useState(cached);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true); // always start loading to fetch fresh

  // ─── Fetch by uid (fallback when phone not available) ────────────────────
  const fetchProfileByUid = useCallback(async (userId) => {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .or(`id.eq.${userId},auth_id.eq.${userId}`)
      .maybeSingle();
    if (data) {
      setProfile(data);
      writeCachedProfile(data);
      if (data.phone) writeCachedPhone(data.phone);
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
        if (updated.phone) writeCachedPhone(updated.phone);
      })
      .subscribe();
    return () => { channel.unsubscribe(); };
  }, [profile?.id]);

  // ─── Boot ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    const boot = async () => {
      try {
        const { data: { session: s } } = await supabase.auth.getSession();
        setSession(s);
        setUser(s?.user ?? null);

        if (!s?.user) {
          setProfile(null);
          writeCachedProfile(null);
          writeCachedPhone(null);
          setLoading(false);
          return;
        }

        // Strategy: use cached phone to fetch profile — it's always correct
        // This avoids auth_id mismatch race condition entirely
        const cachedPhone = readCachedPhone();
        if (cachedPhone) {
          const data = await fetchProfileByPhone(cachedPhone);
          if (data) {
            setProfile(data);
            writeCachedProfile(data);
            // Update auth_id in background so future uid-based queries work
            if (data.auth_id !== s.user.id) {
              supabase.from('profiles')
                .update({ auth_id: s.user.id })
                .eq('id', data.id)
                .then(() => {
                  writeCachedProfile({ ...data, auth_id: s.user.id });
                })
                .catch(() => {});
            }
            setLoading(false);
            return;
          }
        }

        // Fallback: fetch by uid
        await fetchProfileByUid(s.user.id);
      } catch (err) {
        console.error('[Auth] Boot error:', err);
        // Show cached profile if available rather than blank state
        const c = readCachedProfile();
        if (c) setProfile(c);
      } finally {
        setLoading(false);
      }
    };

    boot();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      setUser(s?.user ?? null);
      if (!s?.user) {
        setProfile(null);
        writeCachedProfile(null);
        writeCachedPhone(null);
      }
      // Don't re-fetch on auth state change — boot() already handled it
      // and sign-in sets the profile directly
    });

    return () => { subscription.unsubscribe(); };
  }, [fetchProfileByUid]);

  // ─── SIGN UP ─────────────────────────────────────────────────────────────
  const signUp = useCallback(async ({ name, email, phone, college, gender, pin }) => {
    const cleanPhone = phone.replace(/\D/g, '');

    if (!name?.trim())                                    throw new Error('Name is required.');
    if (!email?.trim() || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
    if (cleanPhone.length !== 10)                         throw new Error('Enter a valid 10-digit mobile number.');
    if (!college?.trim())                                 throw new Error('College is required.');
    if (!gender)                                          throw new Error('Please select your gender.');
    if (!/^\d{4}$/.test(pin))                             throw new Error('PIN must be exactly 4 digits.');

    // Block admin phone from new sign-ups
    if (isAdminPhone(cleanPhone)) {
      throw new Error('This number is reserved. Please use the Log In tab.');
    }

    const { data: byPhone } = await supabase
      .from('profiles').select('id').eq('phone', cleanPhone).maybeSingle();
    if (byPhone) throw new Error('This mobile number is already registered. Try logging in.');

    // Check if phone is banned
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
    writeCachedPhone(cleanPhone);
    setProfile(newProfile);
    return anonData;
  }, []);

  // ─── SIGN IN — phone + PIN ────────────────────────────────────────────────
  const signInWithPhone = useCallback(async ({ phone, pin }) => {
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) throw new Error('Enter a valid 10-digit mobile number.');
    if (!/^\d{4}$/.test(pin))     throw new Error('PIN must be 4 digits.');

    // Load all profiles for this phone, prefer admin
    const { data: profiles, error: profErr } = await supabase
      .from('profiles').select('*').eq('phone', cleanPhone);

    if (profErr) throw new Error(profErr.message);
    if (!profiles || profiles.length === 0)
      throw new Error('No account found with this number. Please sign up first.');

    const prof = profiles.find(p => p.role === 'admin') ?? profiles[0];

    // Ban check
    try {
      const { data: isBanned } = await supabase.rpc('is_phone_banned', { p_phone: cleanPhone });
      if (isBanned) throw new Error('This mobile number has been banned from UniCommute.');
    } catch (banErr) {
      if (banErr.message?.includes('banned')) throw banErr;
    }

    if (prof.pin_hash && !verifyPin(pin, cleanPhone, prof.pin_hash)) {
      throw new Error('Incorrect PIN. Please try again.');
    }

    // Store phone immediately — this is the key that survives refreshes
    writeCachedPhone(cleanPhone);
    writeCachedProfile(prof);
    setProfile(prof);

    // Check for existing compatible session
    const { data: { session: existing } } = await supabase.auth.getSession();
    if (existing?.user && (existing.user.id === prof.id || existing.user.id === prof.auth_id)) {
      if (!prof.pin_hash) {
        await supabase.from('profiles').update({ pin_hash: hashPin(pin, cleanPhone) }).eq('id', prof.id);
      }
      return { session: existing, user: existing.user, profile: prof };
    }

    // Create new anon session
    await supabase.auth.signOut();
    const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr) throw new Error(anonErr.message);

    const newUid = anonData.user.id;

    // Update auth_id asynchronously — phone cache already ensures correct profile on reload
    supabase.from('profiles').update({
      auth_id:  newUid,
      ...(prof.pin_hash ? {} : { pin_hash: hashPin(pin, cleanPhone) }),
    }).eq('id', prof.id).then(() => {
      writeCachedProfile({ ...prof, auth_id: newUid });
    }).catch(() => {});

    return { ...anonData, profile: prof };
  }, []);

  // ─── Sign out ─────────────────────────────────────────────────────────────
  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null); setProfile(null); setSession(null);
    writeCachedProfile(null);
    writeCachedPhone(null);
  }, []);

  // ─── Update profile ───────────────────────────────────────────────────────
  const updateProfile = useCallback(async (updates) => {
    if (!user) return;
    const profileId = profile?.id ?? user.id;
    const { data, error } = await supabase
      .from('profiles').update(updates).eq('id', profileId).select().maybeSingle();
    if (error) throw error;
    if (data) {
      setProfile(data);
      writeCachedProfile(data);
      if (data.phone) writeCachedPhone(data.phone);
    }
    return data;
  }, [user, profile]);

  // ─── isAdmin ──────────────────────────────────────────────────────────────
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
      refreshProfile: async () => {
        const phone = readCachedPhone();
        if (phone) {
          const data = await fetchProfileByPhone(phone);
          if (data) { setProfile(data); writeCachedProfile(data); return data; }
        }
        if (user) return fetchProfileByUid(user.id);
      },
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
