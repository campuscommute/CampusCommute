import { supabase } from '../lib/supabase';

// ─── Get public profile ───────────────────────────────────────────────────────
export async function getProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, college, gender, is_verified, rating, total_rides, avatar_url, created_at')
    .eq('id', userId)
    .single();
  if (error) throw error;
  return data;
}

// ─── Update own profile ───────────────────────────────────────────────────────
export async function updateProfile(userId, updates) {
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── Upload avatar ────────────────────────────────────────────────────────────
export async function uploadAvatar(userId, file) {
  const ext  = file.name.split('.').pop();
  const path = `avatars/${userId}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('campus-commute')
    .upload(path, file, { upsert: true });
  if (uploadErr) throw uploadErr;

  const { data } = supabase.storage.from('campus-commute').getPublicUrl(path);
  await updateProfile(userId, { avatar_url: data.publicUrl });
  return data.publicUrl;
}

// ─── Submit verification docs ─────────────────────────────────────────────────
export async function submitVerification(userId, { college, enrollmentNo, collegeIdFile, selfieFile }) {
  const { data: { session } } = await supabase.auth.getSession();
  const authUid = session?.user?.id ?? userId;

  if (!userId && !authUid) {
    throw new Error('Not signed in. Please sign in and try again.');
  }

  const upload = async (file, folder) => {
    const ext  = file.name.split('.').pop();
    const path = `${folder}/${authUid || userId}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from('campus-commute')
      .upload(path, file, { upsert: true });
    if (error) {
      if (error.message?.includes('Bucket not found') || error.statusCode === '404') {
        throw new Error('Storage not set up. Run create_storage_bucket.sql in Supabase SQL Editor.');
      }
      throw error;
    }
    return supabase.storage.from('campus-commute').getPublicUrl(path).data.publicUrl;
  };

  const collegeIdUrl = collegeIdFile ? await upload(collegeIdFile, 'college-ids') : null;
  const selfieUrl    = selfieFile    ? await upload(selfieFile, 'selfies')         : null;

  const updates = {
    college,
    enrollment_no:       enrollmentNo,
    verification_status: 'pending',
    ...(collegeIdUrl && { college_id_url: collegeIdUrl }),
    ...(selfieUrl    && { selfie_url:     selfieUrl    }),
  };

  // Get the profile's phone to use as reliable lookup key
  // Try all strategies — phone lookup is most reliable
  const { data: profileRow } = await supabase
    .from('profiles')
    .select('id, phone, auth_id')
    .or(`id.eq.${userId},auth_id.eq.${authUid},id.eq.${authUid}`)
    .maybeSingle();

  if (profileRow) {
    // Update by stable profile id
    const { data, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', profileRow.id)
      .select()
      .maybeSingle();
    if (!error && data) return data;
  }

  // Last resort: try each uid directly
  for (const id of [userId, authUid].filter(Boolean)) {
    const { data, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error && data) return data;

    const { data: data2, error: error2 } = await supabase
      .from('profiles')
      .update(updates)
      .eq('auth_id', id)
      .select()
      .maybeSingle();
    if (!error2 && data2) return data2;
  }

  // If all fail, the RLS policy is blocking — use an RPC that bypasses it
  const { data: rpcData, error: rpcErr } = await supabase.rpc('user_submit_verification', {
    p_user_id:           userId || authUid,
    p_auth_uid:          authUid,
    p_college:           college,
    p_enrollment_no:     enrollmentNo || '',
    p_college_id_url:    collegeIdUrl || '',
    p_selfie_url:        selfieUrl    || '',
  });

  if (!rpcErr && rpcData) return rpcData;

  throw new Error('Could not update profile. Please try again.');
}

// ─── Admin: approve / reject verification ────────────────────────────────────
export async function reviewVerification(userId, action) {
  // Use RPC to bypass RLS — the function runs with SECURITY DEFINER
  const { data, error } = await supabase.rpc('admin_review_verification', {
    p_profile_id: userId,
    p_action:     action,
  });

  if (error) {
    // If RPC doesn't exist yet, fall back to direct update
    if (error.message?.includes('function') || error.code === '42883') {
      const updates = {
        verification_status: action === 'approve' ? 'approved' : 'rejected',
        is_verified:         action === 'approve',
        ...(action === 'approve' && { verified_at: new Date().toISOString() }),
      };
      const { data: d, error: e } = await supabase
        .from('profiles').update(updates).eq('id', userId).select().maybeSingle();
      if (e) throw new Error(`Update blocked — your admin session may need refreshing. Sign out and sign back in, then try again.`);
      if (!d) throw new Error('Update blocked — run fix_admin_rls_v2.sql in Supabase SQL Editor first.');
      return d;
    }
    throw error;
  }
  return data;
}

// ─── Admin: get all users ─────────────────────────────────────────────────────
export async function getAllUsers({ search, isVerified, page = 1, limit = 20 } = {}) {
  let query = supabase
    .from('profiles')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1);

  if (search)                query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
  if (isVerified !== undefined) query = query.eq('is_verified', isVerified);

  const { data, error, count } = await query;
  if (error) throw error;
  return { data, total: count };
}

// ─── Admin: get stats ─────────────────────────────────────────────────────────
export async function getAdminStats() {
  const [students, rides, activeRides, pendingVerif] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('rides').select('id', { count: 'exact', head: true }),
    supabase.from('rides').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('verification_status', 'pending'),
  ]);

  return {
    totalStudents:        students.count        ?? 0,
    totalRides:           rides.count           ?? 0,
    activeRides:          activeRides.count     ?? 0,
    pendingVerifications: pendingVerif.count    ?? 0,
  };
}
