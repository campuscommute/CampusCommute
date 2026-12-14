import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle, ArrowLeft, CheckCircle,
  GraduationCap, Mail, Phone, User, X, Lock
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import Button from '../ui/Button';
import PinPad from './PinPad';

const inputCls = (err) => `
  w-full py-3 rounded-2xl bg-surface-50 border text-surface-900 text-sm font-medium
  placeholder:text-surface-300 transition-all duration-200
  focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-300
  ${err ? 'border-red-300 bg-red-50' : 'border-surface-100'}
`;

function ErrorBanner({ msg }) {
  if (!msg) return null;
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
      className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-2xl">
      <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
      <span>{msg}</span>
    </motion.div>
  );
}

function FieldRow({ label, icon, type = 'text', value, onChange, placeholder, error, inputMode, maxLength, readOnly }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">
        {label} {!readOnly && <span className="text-red-400">*</span>}
      </label>
      <div className="relative">
        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-surface-400">{icon}</span>
        <input
          type={type} inputMode={inputMode} value={value} maxLength={maxLength}
          readOnly={readOnly}
          onChange={e => onChange?.(e.target.value)}
          placeholder={placeholder}
          className={`${inputCls(error)} pl-9 pr-4 ${readOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
        />
      </div>
      {error && <p className="text-xs text-red-500 mt-1 pl-1">{error}</p>}
    </div>
  );
}

// ─── COLLEGES ────────────────────────────────────────────────────────────────
const COLLEGES = [
  'GNIOT', 'DTU', 'Jamia Millia Islamia', 'IIT Delhi', 'JNU',
  'IGNOU', 'Amity University', 'IP University', 'DU North Campus',
  'DU South Campus', 'NSUT', 'BITS Pilani', 'Other',
];

// ─── SIGN UP FLOW ─────────────────────────────────────────────────────────────
function SignUpFlow({ onSwitch, onSuccess, onClose }) {
  const { signUp } = useAuth();

  const [step, setStep] = useState('details'); // details → pin → confirm → done
  const [form, setForm] = useState({
    name: '', email: '', phone: '', college: '', gender: '', customCollege: '',
  });
  const [pin,     setPin]     = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [errs,    setErrs]    = useState({});

  const set = k => v => setForm(f => ({ ...f, [k]: v }));

  const validate = () => {
    const e = {};
    if (!form.name.trim())                               e.name    = 'Full name is required';
    if (!form.email.trim())                              e.email   = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(form.email))        e.email   = 'Enter a valid email address';
    if (form.phone.replace(/\D/g,'').length !== 10)      e.phone   = 'Enter a valid 10-digit number';
    if (!form.college)                                   e.college = 'Select your college';
    if (form.college === 'Other' && !form.customCollege.trim())
                                                         e.college = 'Enter your college name';
    if (!form.gender)                                    e.gender  = 'Select your gender';
    setErrs(e);
    return Object.keys(e).length === 0;
  };

  const handleContinue = () => {
    if (!validate()) return;
    setError('');
    setStep('pin');
  };

  const handlePinSet = (val) => {
    setPin(val);
    if (val.length === 4) setTimeout(() => setStep('confirm'), 180);
  };

  const handleConfirm = async (val) => {
    setConfirm(val);
    if (val.length !== 4) return;
    if (val !== pin) {
      setError("PINs don't match.");
      setPin(''); setConfirm('');
      setTimeout(() => setStep('pin'), 350);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const collegeName = form.college === 'Other' ? form.customCollege.trim() : form.college;
      await signUp({
        name:    form.name.trim(),
        email:   form.email.trim(),
        phone:   form.phone,
        college: collegeName,
        gender:  form.gender,
        pin:     val,
      });
      setStep('done');
      setTimeout(() => { onSuccess?.(); onClose?.(); }, 2000);
    } catch (err) {
      setError(err.message);
      setPin(''); setConfirm('');
      setStep('pin');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence mode="wait">

      {/* ── Details ── */}
      {step === 'details' && (
        <motion.div key="details"
          initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.22 }}>

          <div className="text-center mb-5">
            <h2 className="text-2xl font-black text-surface-950">Create account</h2>
            <p className="text-surface-400 text-sm mt-1">Fill in all details to get started</p>
          </div>

          <ErrorBanner msg={error} />

          <div className="space-y-3 mt-3">
            {/* Full Name */}
            <FieldRow
              label="Full Name" icon={<User size={15} />}
              value={form.name} onChange={set('name')}
              placeholder="As on your college ID" error={errs.name}
            />

            {/* Email */}
            <FieldRow
              label="Email Address" icon={<Mail size={15} />} type="email"
              value={form.email} onChange={set('email')}
              placeholder="you@example.com" error={errs.email}
            />

            {/* Phone */}
            <div>
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">
                Mobile Number <span className="text-red-400">*</span>
              </label>
              <div className="relative">
                <Phone size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-surface-400" />
                <span className="absolute left-9 top-1/2 -translate-y-1/2 text-surface-600 text-sm font-bold select-none">+91</span>
                <input
                  type="tel" inputMode="numeric"
                  value={form.phone}
                  onChange={e => set('phone')(e.target.value.replace(/\D/g,'').slice(0,10))}
                  placeholder="98765 43210" maxLength={10}
                  className={`${inputCls(errs.phone)} pl-16 pr-4`}
                />
              </div>
              {errs.phone && <p className="text-xs text-red-500 mt-1 pl-1">{errs.phone}</p>}
            </div>

            {/* College */}
            <div>
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">
                College <span className="text-red-400">*</span>
              </label>
              <div className="relative">
                <GraduationCap size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-surface-400" />
                <select
                  value={form.college}
                  onChange={e => set('college')(e.target.value)}
                  className={`${inputCls(errs.college)} pl-9 pr-4 appearance-none cursor-pointer`}
                >
                  <option value="">Select your college</option>
                  {COLLEGES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {form.college === 'Other' && (
                <input
                  type="text"
                  value={form.customCollege}
                  onChange={e => set('customCollege')(e.target.value)}
                  placeholder="Enter your college name"
                  className={`${inputCls(errs.college)} pl-4 pr-4 mt-2`}
                />
              )}
              {errs.college && <p className="text-xs text-red-500 mt-1 pl-1">{errs.college}</p>}
            </div>

            {/* Gender */}
            <div>
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">
                Gender <span className="text-red-400">*</span>
              </label>
              <div className="flex gap-2">
                {[
                  { val: 'male',   label: 'Male'   },
                  { val: 'female', label: 'Female' },
                  { val: 'other',  label: 'Other'  },
                ].map(({ val, label }) => (
                  <button key={val} type="button"
                    onClick={() => set('gender')(val)}
                    className={`flex-1 py-2.5 rounded-2xl text-sm font-semibold border-2 transition-all ${
                      form.gender === val
                        ? val === 'female'
                          ? 'bg-pink-50 border-pink-400 text-pink-700'
                          : 'bg-brand-50 border-brand-400 text-brand-700'
                        : 'bg-surface-50 border-surface-100 text-surface-500 hover:border-brand-200'
                    }`}
                  >{label}</button>
                ))}
              </div>
              {errs.gender && <p className="text-xs text-red-500 mt-1 pl-1">{errs.gender}</p>}
              {form.gender === 'female' && (
                <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  className="text-xs text-pink-600 mt-1.5 pl-1 font-medium">
                  You can access and post women-only rides.
                </motion.p>
              )}
            </div>

            <Button fullWidth size="lg" onClick={handleContinue} className="mt-1">
              Continue
            </Button>
          </div>

          <p className="text-center text-sm text-surface-500 mt-4">
            Already have an account?{' '}
            <button type="button" onClick={onSwitch}
              className="text-brand-600 font-semibold hover:text-brand-700 transition-colors">
              Log in
            </button>
          </p>
        </motion.div>
      )}

      {/* ── Set PIN ── */}
      {step === 'pin' && (
        <motion.div key="pin"
          initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.22 }}>
          <div className="text-center mb-4">
            <div className="w-12 h-12 rounded-2xl bg-brand-50 flex items-center justify-center mx-auto mb-3">
              <Lock size={22} className="text-brand-600" />
            </div>
            <h2 className="text-2xl font-black text-surface-950">Set your PIN</h2>
            <p className="text-surface-400 text-sm mt-1">Choose a 4-digit PIN to secure your account</p>
          </div>
          <ErrorBanner msg={error} />
          <div className="mt-4"><PinPad value={pin} onChange={handlePinSet} /></div>
          <button onClick={() => { setStep('details'); setPin(''); setError(''); }}
            className="flex items-center justify-center gap-1.5 min-h-[44px] px-4 text-sm text-surface-400 hover:text-surface-700 transition-colors mt-3 mx-auto">
            <ArrowLeft size={14} /> Back
          </button>
        </motion.div>
      )}

      {/* ── Confirm PIN ── */}
      {step === 'confirm' && (
        <motion.div key="confirm"
          initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.22 }}>
          <div className="text-center mb-4">
            <div className="w-12 h-12 rounded-2xl bg-brand-50 flex items-center justify-center mx-auto mb-3">
              <Lock size={22} className="text-brand-600" />
            </div>
            <h2 className="text-2xl font-black text-surface-950">Confirm PIN</h2>
            <p className="text-surface-400 text-sm mt-1">Re-enter the same 4-digit PIN</p>
          </div>
          <ErrorBanner msg={error} />
          <div className="mt-4">
            <PinPad value={confirm} onChange={handleConfirm} disabled={loading} />
            {loading && (
              <div className="flex items-center justify-center gap-2 mt-4 text-sm text-surface-500">
                <div className="w-4 h-4 border-2 border-brand-300 border-t-brand-600 rounded-full animate-spin" />
                Creating your account…
              </div>
            )}
          </div>
          <button onClick={() => { setStep('pin'); setConfirm(''); setError(''); }}
            className="flex items-center gap-1.5 text-xs text-surface-400 hover:text-surface-600 transition-colors mt-5 mx-auto">
            <ArrowLeft size={12} /> Change PIN
          </button>
        </motion.div>
      )}

      {/* ── Done ── */}
      {step === 'done' && (
        <motion.div key="done"
          initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 22 }}
          className="py-8 text-center">
          <motion.div
            initial={{ scale: 0 }} animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 }}
            className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
            <CheckCircle size={40} className="text-green-500" />
          </motion.div>
          <h2 className="text-2xl font-black text-surface-950 mb-2">Account created!</h2>
          <p className="text-surface-400 text-sm">Welcome to UniCommute, {form.name.split(' ')[0]}.</p>
          <div className="mt-4 bg-surface-50 rounded-2xl p-3 text-left space-y-1 text-xs text-surface-500">
            <p><span className="font-semibold">Name:</span> {form.name}</p>
            <p><span className="font-semibold">Phone:</span> +91 {form.phone}</p>
            <p><span className="font-semibold">College:</span> {form.college === 'Other' ? form.customCollege : form.college}</p>
            <p><span className="font-semibold">Gender:</span> {form.gender.charAt(0).toUpperCase() + form.gender.slice(1)}</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── SIGN IN FLOW ─────────────────────────────────────────────────────────────
function SignInFlow({ onSwitch, onSuccess, onClose }) {
  const { signInWithPhone } = useAuth();

  const [phone,   setPhone]   = useState('');
  const [pin,     setPin]     = useState('');
  const [step,    setStep]    = useState('phone');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  const handlePhoneContinue = async () => {
    setError('');
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    setLoading(true);
    try {
      // Check if account exists before asking for PIN
      const { data: existing } = await supabase
        .from('profiles')
        .select('id')
        .eq('phone', cleanPhone)
        .maybeSingle();
      if (!existing) {
        setError('No account found with this number. Please sign up first.');
        return;
      }
      setStep('pin');
    } catch {
      // If query fails just proceed to PIN — will be caught there
      setStep('pin');
    } finally {
      setLoading(false);
    }
  };

  const handlePinEntry = async (val) => {
    setPin(val);
    if (val.length !== 4) return;
    setLoading(true);
    setError('');
    try {
      await signInWithPhone({ phone, pin: val });
      onSuccess?.();
      onClose?.();
    } catch (err) {
      setError(err.message);
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const formatted = phone.replace(/(\d{5})(\d{1,5})/, '$1 $2');

  return (
    <AnimatePresence mode="wait">

      {step === 'phone' && (
        <motion.div key="phone"
          initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.22 }}>
          <div className="text-center mb-5">
            <h2 className="text-2xl font-black text-surface-950">Welcome back</h2>
            <p className="text-surface-400 text-sm mt-1">Enter your registered mobile number</p>
          </div>
          <ErrorBanner msg={error} />
          <div className="space-y-4 mt-3">
            <div>
              <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">
                Mobile Number <span className="text-red-400">*</span>
              </label>
              <div className="relative">
                <Phone size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-surface-400" />
                <span className="absolute left-9 top-1/2 -translate-y-1/2 text-surface-600 text-sm font-bold select-none">+91</span>
                <input
                  type="tel" inputMode="numeric"
                  value={phone}
                  onChange={e => setPhone(e.target.value.replace(/\D/g,'').slice(0,10))}
                  placeholder="98765 43210" maxLength={10}
                  className={`${inputCls(false)} pl-16 pr-4`}
                  onKeyDown={e => e.key === 'Enter' && handlePhoneContinue()}
                />
              </div>
            </div>
            <Button fullWidth size="lg" onClick={handlePhoneContinue} loading={loading}>
              Continue
            </Button>
          </div>
          <p className="text-center text-sm text-surface-500 mt-5">
            No account?{' '}
            <button type="button" onClick={onSwitch}
              className="text-brand-600 font-semibold hover:text-brand-700 transition-colors">
              Sign up free
            </button>
          </p>
        </motion.div>
      )}

      {step === 'pin' && (
        <motion.div key="pin"
          initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.22 }}>
          <div className="text-center mb-6">
            <h2 className="text-2xl font-black text-surface-950">Enter your PIN</h2>
            <p className="text-surface-400 text-sm mt-1 flex items-center justify-center gap-1.5">
              <Phone size={13} className="text-brand-500" />
              +91 {formatted}
            </p>
          </div>
          <ErrorBanner msg={error} />
          <div className="mt-4">
            <PinPad value={pin} onChange={handlePinEntry} disabled={loading} />
            {loading && (
              <div className="flex items-center justify-center gap-2 mt-4 text-sm text-surface-500">
                <div className="w-4 h-4 border-2 border-brand-300 border-t-brand-600 rounded-full animate-spin" />
                Signing in…
              </div>
            )}
          </div>
          <button onClick={() => { setStep('phone'); setPin(''); setError(''); }}
            className="flex items-center gap-1.5 text-xs text-surface-400 hover:text-surface-600 transition-colors mt-5 mx-auto">
            <ArrowLeft size={12} /> Change number
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── MODAL SHELL ──────────────────────────────────────────────────────────────
export default function AuthModal({ open, onClose, defaultTab = 'login', onSuccess, forceGender }) {
  const [tab, setTab] = useState(defaultTab);

  const handleClose = () => {
    onClose?.();
    setTimeout(() => setTab(defaultTab), 300);
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center px-4">
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={handleClose}
          className="absolute inset-0 bg-surface-950/60 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, y: 40, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 40, scale: 0.95 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          className="relative bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="sm:hidden flex justify-center pt-3">
            <div className="w-10 h-1 bg-surface-200 rounded-full" />
          </div>

          <button onClick={handleClose}
            className="absolute top-3 right-3 w-11 h-11 rounded-full bg-surface-100 hover:bg-surface-200 flex items-center justify-center text-surface-500 transition-colors z-10">
            <X size={18} />
          </button>

          <div className="flex justify-center pt-6 pb-2">
            <img src="/logo.png" alt="UniCommute" className="w-12 h-12 rounded-2xl object-cover shadow-sm"
              onError={e => { e.target.style.display='none'; }} />
          </div>

          <div className="flex gap-1 mx-6 mt-4 bg-surface-100 rounded-2xl p-1">
            {[['login','Log In'],['register','Sign Up']].map(([t, label]) => (
              <button key={t} onClick={() => setTab(t)}
                className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200
                  ${tab === t ? 'bg-white text-surface-900 shadow-sm' : 'text-surface-500 hover:text-surface-700'}`}>
                {label}
              </button>
            ))}
          </div>

          <div className="px-5 pb-6 pt-4 overflow-y-auto" style={{ maxHeight: 'min(80vh, 640px)' }}>
            <AnimatePresence mode="wait">
              {tab === 'login'
                ? <SignInFlow    key="login"    onSwitch={() => setTab('register')} onSuccess={onSuccess} onClose={handleClose} />
                : <SignUpFlow    key="register" onSwitch={() => setTab('login')}    onSuccess={onSuccess} onClose={handleClose} />
              }
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
