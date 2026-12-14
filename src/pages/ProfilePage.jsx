import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, Bell, Camera, Car, CheckCircle, ChevronRight,
  GraduationCap, Heart, HelpCircle, IdCard,
  LayoutDashboard, Lock, LogOut, Mail, MapPin,
  Phone, Save, Shield, Star, TrendingUp, User, Users, X
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import Avatar from '../components/ui/Avatar';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import Toggle from '../components/ui/Toggle';
import { useToast } from '../components/ui/Toast';

// ─── Read-only info row ───────────────────────────────────────────────────────
function InfoRow({ icon, label, value, locked = true }) {
  return (
    <div className="flex items-center gap-3 py-3.5 px-4">
      <div className="w-9 h-9 rounded-xl bg-surface-50 flex items-center justify-center flex-shrink-0">
        <span className="text-surface-500">{icon}</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-surface-400 font-medium">{label}</p>
        <p className="text-sm font-semibold text-surface-900 mt-0.5 truncate">
          {value || <span className="text-surface-300 font-normal">Not set</span>}
        </p>
      </div>
      {locked && (
        <Lock size={13} className="text-surface-300 flex-shrink-0" />
      )}
    </div>
  );
}

// ─── Clickable action row ─────────────────────────────────────────────────────
function ActionRow({ icon, label, value, onClick, toggle, toggled, onToggle, danger }) {
  return (
    <motion.button
      type="button"
      onClick={toggle ? undefined : onClick}
      whileHover={!toggle ? { x: 2 } : {}}
      transition={{ type: 'spring', stiffness: 400, damping: 25 }}
      className={`w-full flex items-center gap-3 py-3.5 px-4 rounded-2xl transition-colors text-left
        ${toggle ? '' : danger
          ? 'hover:bg-red-50 cursor-pointer'
          : 'hover:bg-surface-50 cursor-pointer'}`}
    >
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0
        ${danger ? 'bg-red-50' : 'bg-surface-50'}`}>
        <span className={danger ? 'text-red-500' : 'text-surface-500'}>{icon}</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-semibold ${danger ? 'text-red-600' : 'text-surface-800'}`}>{label}</p>
        {value && <p className="text-xs text-surface-400 mt-0.5 truncate">{value}</p>}
      </div>
      {toggle
        ? <Toggle checked={toggled} onChange={onToggle} size="sm" />
        : <ChevronRight size={16} className="text-surface-300 flex-shrink-0" />
      }
    </motion.button>
  );
}

function Section({ title, children, dividers = true }) {
  return (
    <div className="bg-white rounded-3xl card-shadow border border-surface-50 overflow-hidden mb-4">
      <div className="px-4 pt-4 pb-1">
        <p className="text-xs font-bold text-surface-400 uppercase tracking-wider px-1">{title}</p>
      </div>
      <div className={`px-1 pb-2 ${dividers ? 'divide-y divide-surface-50' : ''}`}>
        {children}
      </div>
    </div>
  );
}

function StatCard({ icon, value, label, delay }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, type: 'spring', stiffness: 300, damping: 24 }}
      className="text-center">
      <div className="flex justify-center mb-1">{icon}</div>
      <p className="text-2xl font-black text-surface-950">{value ?? '—'}</p>
      <p className="text-xs text-surface-400 font-medium">{label}</p>
    </motion.div>
  );
}

// ─── Avatar change sheet ──────────────────────────────────────────────────────
function AvatarSheet({ open, onClose, profile, onSaved }) {
  const { updateProfile } = useAuth();
  const toast    = useToast();
  const fileRef  = useRef(null);
  const [preview,  setPreview]  = useState(null);
  const [file,     setFile]     = useState(null);
  const [saving,   setSaving]   = useState(false);

  const handlePick = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith('image/')) { toast('Please choose an image file', 'error'); return; }
    if (f.size > 5 * 1024 * 1024) { toast('Image must be under 5 MB', 'error'); return; }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const handleSave = async () => {
    if (!file) return;
    setSaving(true);
    try {
      const ext  = file.name.split('.').pop();
      const path = `avatars/${profile.id}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from('campus-commute')
        .upload(path, file, { upsert: true });
      if (upErr) {
        if (upErr.message?.includes('Bucket not found')) {
          throw new Error('Storage not set up yet. Run create_storage_bucket.sql in Supabase.');
        }
        throw upErr;
      }
      const { data } = supabase.storage.from('campus-commute').getPublicUrl(path);
      await updateProfile({ avatar_url: data.publicUrl });
      toast('Photo updated!', 'success');
      onSaved?.();
      onClose();
    } catch (err) {
      toast(err.message || 'Failed to upload photo', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end justify-center">
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose} className="absolute inset-0 bg-surface-950/60 backdrop-blur-sm" />
        <motion.div
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          className="relative bg-white rounded-t-3xl w-full max-w-md p-6 shadow-2xl">

          <div className="flex justify-center mb-1">
            <div className="w-10 h-1 bg-surface-200 rounded-full" />
          </div>

          <div className="flex items-center justify-between mt-3 mb-5">
            <h3 className="text-lg font-black text-surface-950">Change Photo</h3>
            <button onClick={onClose}
              className="w-8 h-8 rounded-full bg-surface-100 flex items-center justify-center text-surface-500 hover:bg-surface-200 transition-colors">
              <X size={16} />
            </button>
          </div>

          {/* Preview */}
          <div className="flex flex-col items-center gap-4 mb-6">
            <div className="w-28 h-28 rounded-3xl overflow-hidden bg-surface-100 border-2 border-surface-200 shadow-sm">
              {preview ? (
                <img src={preview} alt="preview" className="w-full h-full object-cover" />
              ) : profile?.avatar_url ? (
                <img src={profile.avatar_url} alt="current" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-brand-50 flex items-center justify-center">
                  <span className="text-3xl font-black text-brand-600">
                    {(profile?.name || 'U').split(' ').map(n => n[0]).slice(0,2).join('').toUpperCase()}
                  </span>
                </div>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePick} />
            <Button variant="secondary" size="sm" icon={<Camera size={15} />}
              onClick={() => fileRef.current?.click()}>
              Choose Photo
            </Button>
          </div>

          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button className="flex-1" loading={saving} disabled={!file}
              icon={<Camera size={15} />} onClick={handleSave}>
              Save Photo
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

// ─── Emergency Contact sheet ──────────────────────────────────────────────────
function EmergencyContactSheet({ open, onClose, profile, onSaved }) {
  const { updateProfile } = useAuth();
  const toast = useToast();
  const existing = profile?.emergency_contact ?? {};
  const [name,    setName]    = useState(existing.name  || '');
  const [phone,   setPhone]   = useState(existing.phone || '');
  const [saving,  setSaving]  = useState(false);

  // Sync when profile changes
  useEffect(() => {
    if (open) {
      const ec = profile?.emergency_contact ?? {};
      setName(ec.name  || '');
      setPhone(ec.phone || '');
    }
  }, [open, profile]);

  const handleSave = async () => {
    if (!name.trim())                              { toast('Enter contact name', 'error'); return; }
    if (phone.replace(/\D/g,'').length !== 10)     { toast('Enter a valid 10-digit number', 'error'); return; }
    setSaving(true);
    try {
      await updateProfile({
        emergency_contact: {
          name:  name.trim(),
          phone: phone.replace(/\D/g,''),
        },
      });
      toast('Emergency contact saved!', 'success');
      onSaved?.();
      onClose();
    } catch (err) {
      toast(err.message || 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const inputCls = `w-full px-4 py-3 rounded-2xl bg-surface-50 border border-surface-100
    text-surface-900 text-sm font-medium placeholder:text-surface-300
    focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-300 transition-all`;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end justify-center">
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose} className="absolute inset-0 bg-surface-950/60 backdrop-blur-sm" />
        <motion.div
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          className="relative bg-white rounded-t-3xl w-full max-w-md p-6 shadow-2xl"
        >
          <div className="flex justify-center mb-1">
            <div className="w-10 h-1 bg-surface-200 rounded-full" />
          </div>
          <div className="flex items-center justify-between mt-3 mb-2">
            <div>
              <h3 className="text-lg font-black text-surface-950">Emergency Contact</h3>
              <p className="text-xs text-surface-400 mt-0.5">Notified with your location when you tap SOS</p>
            </div>
            <button onClick={onClose}
              className="w-8 h-8 rounded-full bg-surface-100 flex items-center justify-center text-surface-500 hover:bg-surface-200 transition-colors">
              <X size={16} />
            </button>
          </div>

          {/* SOS info banner */}
          <div className="bg-red-50 border border-red-100 rounded-2xl px-4 py-3 mb-5 flex items-start gap-2.5">
            <AlertTriangle size={15} className="text-red-500 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-red-600 leading-relaxed">
              When you press <strong>SOS</strong> during a ride, we'll send your contact a WhatsApp message with your live GPS location, ride details, and driver info.
            </p>
          </div>

          <div className="space-y-4 mb-6">
            <div>
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">
                Contact Name <span className="text-red-400">*</span>
              </label>
              <div className="relative">
                <User size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-surface-400" />
                <input value={name} onChange={e => setName(e.target.value)}
                  placeholder="Parent or guardian name"
                  className={`${inputCls} pl-9`} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">
                WhatsApp Number <span className="text-red-400">*</span>
              </label>
              <div className="relative">
                <Phone size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-surface-400" />
                <span className="absolute left-9 top-1/2 -translate-y-1/2 text-surface-600 text-sm font-bold select-none">+91</span>
                <input
                  type="tel" inputMode="numeric"
                  value={phone}
                  onChange={e => setPhone(e.target.value.replace(/\D/g,'').slice(0,10))}
                  placeholder="98765 43210" maxLength={10}
                  className={`${inputCls} pl-16`}
                />
              </div>
              <p className="text-xs text-surface-400 mt-1 pl-1">Must be active on WhatsApp to receive SOS alerts.</p>
            </div>
          </div>

          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button className="flex-1" loading={saving} icon={<Save size={15} />} onClick={handleSave}>
              Save Contact
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
export default function ProfilePage() {
  const navigate = useNavigate();
  const toast    = useToast();
  const { profile, isVerified, isAdmin, signOut, refreshProfile, updateProfile } = useAuth();

  const [avatarOpen,     setAvatarOpen]     = useState(false);
  const [emergencyOpen,  setEmergencyOpen]  = useState(false);
  const [notifications, setNotifications] = useState(profile?.preferences?.notifications ?? true);
  const [rideUpdates,   setRideUpdates]   = useState(profile?.preferences?.rideUpdates   ?? true);
  const [womenOnly,     setWomenOnly]     = useState(profile?.preferences?.womenOnly     ?? false);

  // Always fetch fresh on mount so verified badge reflects DB
  useEffect(() => { refreshProfile?.(); }, []);

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
    toast('Signed out successfully', 'success');
  };

  const handlePrefToggle = async (key, val) => {
    try {
      await updateProfile({ preferences: { ...(profile?.preferences ?? {}), [key]: val } });
      toast('Preference saved', 'success');
    } catch {
      toast('Could not save preference', 'error');
    }
  };

  const displayName    = profile?.name    || 'Your Name';
  const displayPhone   = profile?.phone   ? `+91 ${profile.phone}` : 'Not set';
  const displayEmail   = profile?.email   || 'Not set';
  const displayCollege = profile?.college || 'Not set';
  const displayGender  = profile?.gender
    ? profile.gender.charAt(0).toUpperCase() + profile.gender.slice(1)
    : 'Not set';
  const joinedDate = profile?.created_at
    ? new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' })
        .format(new Date(profile.created_at))
    : '—';

  return (
    <div className="min-h-screen bg-surface-50 pt-20 pb-28 sm:pb-8">
      <div className="max-w-lg mx-auto px-4 sm:px-6">

        {/* ── Hero card ── */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="bg-white rounded-3xl p-6 card-shadow border border-surface-50 mb-5 mt-4">

          <div className="flex items-start gap-4">
            {/* Avatar — only photo is changeable */}
            <div className="relative flex-shrink-0">
              {profile?.avatar_url ? (
                <img src={profile.avatar_url} alt={displayName}
                  className="w-24 h-24 rounded-3xl object-cover border-2 border-surface-100 shadow-sm" />
              ) : (
                <div className="w-24 h-24 rounded-3xl bg-brand-50 border-2 border-brand-100 flex items-center justify-center shadow-sm">
                  <span className="text-3xl font-black text-brand-600">
                    {displayName.split(' ').map(n => n[0]).slice(0,2).join('').toUpperCase()}
                  </span>
                </div>
              )}
              {/* Only the photo can be changed */}
              <motion.button
                onClick={() => setAvatarOpen(true)}
                whileHover={{ scale: 1.15 }} whileTap={{ scale: 0.9 }}
                className="absolute -bottom-1 -right-1 w-8 h-8 bg-brand-600 rounded-full flex items-center justify-center shadow-md border-2 border-white"
                title="Change photo"
              >
                <Camera size={13} className="text-white" />
              </motion.button>
            </div>

            {/* Name + badges */}
            <div className="flex-1 min-w-0 pt-1">
              <h2 className="text-xl font-black text-surface-950 truncate">{displayName}</h2>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                {isVerified
                  ? <Badge variant="brand">Verified Student</Badge>
                  : <Badge variant="warning">Unverified</Badge>
                }
                {profile?.college && (
                  <Badge variant="neutral" className="max-w-[140px] truncate">{profile.college}</Badge>
                )}
                {profile?.gender && (
                  <Badge variant="neutral" className="capitalize">{profile.gender}</Badge>
                )}
              </div>
              <p className="text-xs text-surface-400 mt-2 flex items-center gap-1">
                <MapPin size={11} /> Member since {joinedDate}
              </p>
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-3 mt-5 pt-5 border-t border-surface-100">
            <StatCard icon={<TrendingUp size={16} className="text-brand-500" />}
              value={profile?.total_rides ?? 0} label="Rides" delay={0.1} />
            <StatCard icon={<Star size={16} className="text-amber-500" />}
              value={profile?.rating ? Number(profile.rating).toFixed(1) : '—'} label="Rating" delay={0.18} />
            <StatCard icon={<Heart size={16} className="text-red-400" />}
              value={profile?.total_reviews ?? 0} label="Reviews" delay={0.26} />
          </div>
        </motion.div>

        {/* ── Account Information — all locked ── */}
        <Section title="Account Information">
          <div className="bg-amber-50 border-b border-amber-100 mx-3 mb-1 mt-1 rounded-2xl px-3 py-2 flex items-center gap-2">
            <Lock size={12} className="text-amber-500 flex-shrink-0" />
            <p className="text-xs text-amber-700 font-medium">
              These details are set at registration and cannot be changed.
            </p>
          </div>
          <InfoRow icon={<User size={16} />}         label="Full Name"       value={displayName} />
          <InfoRow icon={<Phone size={16} />}        label="Mobile Number"   value={displayPhone} />
          <InfoRow icon={<Mail size={16} />}         label="Email Address"   value={displayEmail} />
          <InfoRow icon={<GraduationCap size={16} />} label="College"        value={displayCollege} />
          <InfoRow icon={<User size={16} />}         label="Gender"          value={displayGender} />
          {profile?.enrollment_no && (
            <InfoRow icon={<IdCard size={16} />} label="Enrollment No." value={profile.enrollment_no} />
          )}
          {/* College ID document link */}
          {profile?.college_id_url && (
            <div className="flex items-center gap-3 py-3.5 px-4">
              <div className="w-9 h-9 rounded-xl bg-surface-50 flex items-center justify-center flex-shrink-0">
                <IdCard size={16} className="text-surface-500" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-surface-400 font-medium">College ID</p>
                <a href={profile.college_id_url} target="_blank" rel="noreferrer"
                  className="text-sm font-semibold text-brand-600 hover:text-brand-700 transition-colors">
                  View uploaded ID →
                </a>
              </div>
              <Lock size={13} className="text-surface-300 flex-shrink-0" />
            </div>
          )}
        </Section>

        {/* ── Emergency Contact ── */}
        <Section title="Emergency Contact">
          {profile?.emergency_contact?.phone ? (
            <ActionRow
              icon={<AlertTriangle size={16} className="text-red-500" />}
              label={profile.emergency_contact.name || 'Emergency Contact'}
              value={`+91 ${profile.emergency_contact.phone} · Tap SOS to alert via WhatsApp`}
              onClick={() => setEmergencyOpen(true)}
            />
          ) : (
            <div className="px-4 py-4">
              <div className="bg-red-50 border border-red-100 rounded-2xl p-4 flex items-start gap-3">
                <AlertTriangle size={18} className="text-red-500 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-sm font-bold text-red-700">No emergency contact set</p>
                  <p className="text-xs text-red-500 mt-0.5 mb-3">
                    Add a contact to receive your location via WhatsApp when you tap SOS during a ride.
                  </p>
                  <Button size="sm" variant="danger" onClick={() => setEmergencyOpen(true)}
                    icon={<Phone size={14} />}>
                    Add Emergency Contact
                  </Button>
                </div>
              </div>
            </div>
          )}
          {profile?.emergency_contact?.phone && (
            <div className="px-4 pb-3">
              <button onClick={() => setEmergencyOpen(true)}
                className="text-xs text-brand-600 font-semibold hover:text-brand-700 transition-colors">
                Edit contact →
              </button>
            </div>
          )}
        </Section>

        {/* ── Verification ── */}
        <Section title="Verification">
          <ActionRow
            icon={isVerified
              ? <CheckCircle size={16} className="text-green-500" />
              : <Shield size={16} />}
            label={isVerified ? 'Verified Student' : 'Get Verified'}
            value={isVerified
              ? 'College ID + Selfie confirmed'
              : 'Upload your college ID to unlock all features'}
            onClick={() => navigate('/verification')}
          />
        </Section>

        {/* ── Ride Preferences ── */}
        <Section title="Ride Preferences">
          {/* Women Only toggle — only shown to female users */}
          {profile?.gender === 'female' && (
            <ActionRow icon={<Users size={16} />}
              label="Women Only Rides" value="Show only female drivers"
              toggle toggled={womenOnly}
              onToggle={val => { setWomenOnly(val); handlePrefToggle('womenOnly', val); }}
            />
          )}
          <ActionRow icon={<Shield size={16} />}
            label="Auto-share Location" value="Share with emergency contact during rides"
            toggle toggled={true}
            onToggle={() => toast('Preference updated', 'success')}
          />
        </Section>

        {/* ── Notifications ── */}
        <Section title="Notifications">
          <ActionRow icon={<Bell size={16} />}
            label="Push Notifications" value={notifications ? 'Enabled' : 'Disabled'}
            toggle toggled={notifications}
            onToggle={val => { setNotifications(val); handlePrefToggle('notifications', val); toast(val ? 'Notifications enabled' : 'Disabled', 'info'); }}
          />
          <ActionRow icon={<Bell size={16} />}
            label="Ride Updates" value={rideUpdates ? 'Enabled' : 'Disabled'}
            toggle toggled={rideUpdates}
            onToggle={val => { setRideUpdates(val); handlePrefToggle('rideUpdates', val); toast(val ? 'Ride updates on' : 'Off', 'info'); }}
          />
        </Section>

        {/* ── Account ── */}
        <Section title="Account">
          {isAdmin && (
            <ActionRow icon={<LayoutDashboard size={16} className="text-brand-600" />}
              label="Admin Panel" value="Use the Admin button in the top navigation"
              onClick={() => toast('Use the Admin button in the navbar', 'info')}
            />
          )}
          <ActionRow icon={<HelpCircle size={16} />}
            label="Help & Support" value="FAQs, contact support, track your tickets"
            onClick={() => navigate('/support')}
          />
          <ActionRow icon={<Lock size={16} />}
            label="Change PIN" value="Update your 4-digit login PIN"
            onClick={() => toast('PIN change coming soon', 'info')}
          />
          <ActionRow icon={<LogOut size={16} />}
            label="Sign Out" danger onClick={handleSignOut}
          />
        </Section>

        <p className="text-center text-xs text-surface-300 pb-4">
          Campus Commute v1.0 · Built with care for students
        </p>
      </div>

      {/* Avatar change sheet */}
      <AvatarSheet
        open={avatarOpen}
        onClose={() => setAvatarOpen(false)}
        profile={profile}
        onSaved={refreshProfile}
      />

      {/* Emergency contact sheet */}
      <EmergencyContactSheet
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        profile={profile}
        onSaved={refreshProfile}
      />
    </div>
  );
}
