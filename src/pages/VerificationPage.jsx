import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, Camera, CheckCircle, Clock,
  GraduationCap, Loader, Shield, Upload, X
} from 'lucide-react';
import { useRef, useState } from 'react';
import Button from '../components/ui/Button';
import { useToast } from '../components/ui/Toast';
import { submitVerification } from '../services/usersService';
import { checkSelfieWithAI, saveAICheckResult } from '../services/aiVerificationService';
import { useAuth } from '../context/AuthContext';

const STEPS = [
  { label: 'College ID', icon: <GraduationCap size={20} /> },
  { label: 'Selfie',     icon: <Camera size={20} />        },
  { label: 'Review',     icon: <Shield size={20} />        },
];

// ─── Step indicator ───────────────────────────────────────────────────────────
function StepIndicator({ currentStep }) {
  return (
    <div className="flex items-start justify-center mb-10">
      {STEPS.map((step, i) => {
        const done   = i < currentStep;
        const active = i === currentStep;
        return (
          <div key={step.label} className="flex items-start">
            <div className="flex flex-col items-center w-16 sm:w-20">
              <motion.div
                animate={{ scale: active ? 1.08 : 1 }}
                transition={{ duration: 0.3 }}
                className={`w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-sm transition-all duration-300
                  ${done   ? 'bg-brand-600 text-white shadow-sm'
                  : active ? 'bg-brand-600 text-white shadow-md ring-4 ring-brand-100'
                  :          'bg-surface-100 text-surface-400'}`}
              >
                {done ? <CheckCircle size={18} /> : step.icon}
              </motion.div>
              <span className={`text-[11px] font-semibold mt-1.5 text-center leading-tight
                ${active ? 'text-brand-600' : done ? 'text-surface-600' : 'text-surface-300'}`}>
                {step.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div className="mt-5 mx-1 w-8 sm:w-12">
                <motion.div className="h-0.5 w-full"
                  animate={{ backgroundColor: done ? '#4a51e8' : '#e4e8f2' }}
                  transition={{ duration: 0.4 }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Upload Zone ──────────────────────────────────────────────────────────────
function UploadZone({ label, hint, icon, uploaded, onUpload, accept = 'image/*,.pdf' }) {
  const inputRef = useRef(null);
  return (
    <motion.div
      onClick={() => inputRef.current?.click()}
      whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }}
      className={`relative border-2 border-dashed rounded-3xl p-8 text-center cursor-pointer
        transition-all duration-300 group
        ${uploaded
          ? 'border-green-400 bg-green-50'
          : 'border-surface-200 bg-surface-50 hover:border-brand-300 hover:bg-brand-50/30'}`}
    >
      <input ref={inputRef} type="file" accept={accept} className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) onUpload(f); }} />
      <AnimatePresence mode="wait">
        {uploaded ? (
          <motion.div key="done" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 20 }}
            className="flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-green-100 flex items-center justify-center">
              <CheckCircle size={28} className="text-green-500" />
            </div>
            <div>
              <p className="font-bold text-green-700">{label} uploaded</p>
              <p className="text-xs text-green-500 mt-1">Looking good!</p>
            </div>
          </motion.div>
        ) : (
          <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-surface-100 group-hover:bg-brand-100 transition-colors
                            flex items-center justify-center text-surface-400 group-hover:text-brand-500">
              {icon}
            </div>
            <div>
              <p className="font-semibold text-surface-700 group-hover:text-surface-900">{label}</p>
              <p className="text-xs text-surface-400 mt-1">{hint}</p>
            </div>
            <span className="text-xs bg-white border border-surface-200 text-surface-500 px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-sm">
              <Upload size={12} /> Choose file
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ─── AI check result banner ───────────────────────────────────────────────────
function AIResultBanner({ result }) {
  if (!result || result.status === 'skipped') return null;

  const cfg = {
    passed:     { bg: 'bg-green-50 border-green-200',  icon: <CheckCircle size={15} className="text-green-500 flex-shrink-0" />, text: 'text-green-700' },
    suspicious: { bg: 'bg-amber-50 border-amber-200',  icon: <AlertTriangle size={15} className="text-amber-500 flex-shrink-0" />, text: 'text-amber-700' },
    failed:     { bg: 'bg-red-50 border-red-200',      icon: <X size={15} className="text-red-500 flex-shrink-0" />, text: 'text-red-700' },
  }[result.status] ?? { bg: 'bg-surface-50 border-surface-200', icon: null, text: 'text-surface-600' };

  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
      className={`flex items-start gap-2.5 p-3.5 rounded-2xl border mt-3 ${cfg.bg}`}>
      {cfg.icon}
      <div className="min-w-0">
        <p className={`text-xs font-bold ${cfg.text}`}>
          {result.status === 'passed'     ? 'AI Verification Passed'  :
           result.status === 'suspicious' ? 'Image Flagged for Review' :
                                            'Verification Failed'}
        </p>
        <p className={`text-xs mt-0.5 ${cfg.text} opacity-80`}>{result.detail}</p>
      </div>
    </motion.div>
  );
}

// ─── Step 1: College ID ───────────────────────────────────────────────────────
function StepCollegeID({ onNext }) {
  const [idFile,  setIdFile]  = useState(null);
  const [name,    setName]    = useState('');
  const [college, setCollege] = useState('');
  const [enroll,  setEnroll]  = useState('');

  const inputClass = `w-full px-4 py-3 rounded-2xl bg-surface-50 border border-surface-100
    text-surface-900 font-medium text-sm placeholder:text-surface-300
    focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-300 transition-all duration-200`;

  return (
    <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.3 }}>
      <h2 className="text-2xl font-black text-surface-950 mb-1 text-center">Upload your College ID</h2>
      <p className="text-surface-500 text-sm text-center mb-6">Your ID is only used for verification and kept private.</p>

      <UploadZone label="College ID" hint="JPG, PNG or PDF · Max 5MB"
        icon={<Upload size={24} />} uploaded={!!idFile} onUpload={setIdFile} />

      <div className="grid gap-4 mt-5">
        <div>
          <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">Full Name</label>
          <input className={inputClass} placeholder="As on college ID" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">College</label>
          <select className={`${inputClass} cursor-pointer`} value={college} onChange={e => setCollege(e.target.value)}>
            <option value="">Select college</option>
            {['GNIOT', 'DTU', 'Jamia Millia Islamia', 'IIT Delhi', 'JNU', 'IGNOU', 'Amity University', 'Other'].map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">Enrollment Number</label>
          <input className={inputClass} placeholder="e.g. GN2024001" value={enroll} onChange={e => setEnroll(e.target.value)} />
        </div>
      </div>

      <Button fullWidth size="lg" className="mt-6"
        disabled={!idFile || !name || !college || !enroll}
        onClick={() => onNext({ idFile, name, college, enroll })}>
        Continue
      </Button>
    </motion.div>
  );
}

// ─── Step 2: Selfie + AI check ────────────────────────────────────────────────
function StepSelfie({ onNext, loading }) {
  const [selfieFile, setSelfieFile] = useState(null);
  const [checking,   setChecking]   = useState(false);
  const [aiResult,   setAiResult]   = useState(null);

  const handleFileSelect = async (file) => {
    // Validate file type — must be image (not PDF, not video)
    if (!file.type.startsWith('image/')) {
      setSelfieFile(null);
      setAiResult({
        status: 'failed',
        faceDetected: false,
        isRealFace: false,
        isAIGenerated: false,
        faceConfidence: 0,
        detail: 'Please upload an image file (JPG or PNG), not a PDF or document.',
      });
      return;
    }

    // Size check — max 10MB
    if (file.size > 10 * 1024 * 1024) {
      setAiResult({
        status: 'failed',
        faceDetected: false,
        isRealFace: false,
        isAIGenerated: false,
        faceConfidence: 0,
        detail: 'Image is too large. Please use a photo under 10MB.',
      });
      return;
    }

    setSelfieFile(file);
    setAiResult(null);
    setChecking(true);

    try {
      const result = await checkSelfieWithAI(file);
      setAiResult(result);
    } catch {
      setAiResult({
        status: 'skipped',
        faceDetected: null,
        isRealFace: null,
        isAIGenerated: null,
        faceConfidence: null,
        detail: 'AI check could not run. Admin will review manually.',
      });
    } finally {
      setChecking(false);
    }
  };

  // Block submission if AI says it's definitely AI-generated or no face
  const isBlocked = aiResult?.status === 'failed';
  const isSuspicious = aiResult?.status === 'suspicious';

  return (
    <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.3 }}>
      <h2 className="text-2xl font-black text-surface-950 mb-1 text-center">Take a Selfie</h2>
      <p className="text-surface-500 text-sm text-center mb-6">
        A clear, well-lit photo of your face. No filters, no AI images.
      </p>

      <UploadZone
        label="Take or upload selfie"
        hint="JPG or PNG only · Must be a real photo of your face"
        icon={<Camera size={28} />}
        uploaded={!!selfieFile && !isBlocked}
        onUpload={handleFileSelect}
        accept="image/jpeg,image/png,image/webp"
      />

      {/* AI checking spinner */}
      {checking && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          className="flex items-center gap-2.5 mt-3 p-3.5 rounded-2xl bg-brand-50 border border-brand-100">
          <Loader size={15} className="text-brand-500 animate-spin flex-shrink-0" />
          <div>
            <p className="text-xs font-bold text-brand-700">Analysing image with AI…</p>
            <p className="text-xs text-brand-500 mt-0.5">Checking for real face and verifying authenticity</p>
          </div>
        </motion.div>
      )}

      {/* AI result */}
      <AIResultBanner result={aiResult} />

      {/* Tips */}
      <div className="mt-4 bg-surface-50 rounded-2xl p-4 border border-surface-100">
        <p className="text-xs font-semibold text-surface-600 mb-2">Requirements</p>
        <ul className="space-y-1.5">
          {[
            'Real photo of your face — not AI generated, not a drawing',
            'Face must be clearly visible and centered',
            'Good lighting — avoid strong backlighting',
            'Remove sunglasses, masks, or hats',
          ].map(tip => (
            <li key={tip} className="flex items-start gap-2 text-xs text-surface-500">
              <CheckCircle size={12} className="text-green-500 mt-0.5 flex-shrink-0" />
              {tip}
            </li>
          ))}
        </ul>
      </div>

      {/* Suspicious warning */}
      {isSuspicious && (
        <div className="mt-3 p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
          <p className="text-xs font-semibold text-amber-700 mb-1">Your image has been flagged</p>
          <p className="text-xs text-amber-600">
            You can still submit — your verification will be manually reviewed by our admin team
            and may take longer than usual. If you have a better photo, tap the upload zone to replace it.
          </p>
        </div>
      )}

      <Button fullWidth size="lg" className="mt-5"
        disabled={!selfieFile || isBlocked || checking}
        loading={loading}
        onClick={() => onNext({ selfieFile, aiResult })}>
        {isBlocked ? 'Please Upload a Valid Selfie' : 'Submit for Review'}
      </Button>
    </motion.div>
  );
}

// ─── Step 3: Review pending ───────────────────────────────────────────────────
function StepReview({ aiStatus }) {
  const isSuspicious = aiStatus === 'suspicious';

  return (
    <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }} transition={{ type: 'spring', stiffness: 280, damping: 22 }}
      className="text-center">
      <div className="flex justify-center mb-6">
        <div className="relative">
          <motion.div className="w-24 h-24 rounded-3xl bg-brand-50 flex items-center justify-center"
            animate={{ rotate: [0, 5, -5, 0] }} transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}>
            <GraduationCap size={44} className="text-brand-600" />
          </motion.div>
          <motion.div
            className={`absolute -top-1 -right-1 w-8 h-8 rounded-full border-2 border-white flex items-center justify-center shadow-sm
              ${isSuspicious ? 'bg-amber-500' : 'bg-amber-400'}`}
            animate={{ scale: [1, 1.2, 1] }} transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}>
            <Clock size={14} className="text-white" />
          </motion.div>
        </div>
      </div>

      <h2 className="text-2xl font-black text-surface-950 mb-2">
        {isSuspicious ? 'Under Manual Review' : 'Verification Pending'}
      </h2>
      <p className="text-surface-500 mb-6 max-w-xs mx-auto leading-relaxed text-sm">
        {isSuspicious
          ? 'Your selfie was flagged by our AI check and will be manually reviewed by our team. This may take a bit longer.'
          : "We're reviewing your documents. This usually takes under 30 minutes."}
      </p>

      {isSuspicious && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-5 text-left">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={16} className="text-amber-500 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-amber-700">Why was my image flagged?</p>
              <p className="text-xs text-amber-600 mt-1 leading-relaxed">
                Our AI detected that your selfie may not be a genuine real-time photo.
                This could be a false positive. A human admin will review your documents
                and approve your account if everything looks legitimate.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="bg-surface-50 rounded-2xl p-5 text-left mb-6 border border-surface-100">
        {[
          { label: 'Documents received',          done: true  },
          { label: 'AI image check complete',      done: true, suspicious: isSuspicious },
          { label: 'ID verification in progress',  done: false, active: true },
          { label: 'Selfie match',                 done: false },
          { label: 'Account activated',            done: false },
        ].map((s, i) => (
          <div key={i} className="flex items-center gap-3 py-2">
            <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 ${
              s.done && s.suspicious ? 'bg-amber-400' :
              s.done  ? 'bg-green-500' :
              s.active ? 'bg-amber-400 animate-pulse' : 'bg-surface-200'
            }`}>
              {s.done
                ? s.suspicious
                  ? <AlertTriangle size={10} className="text-white" />
                  : <CheckCircle size={12} className="text-white" />
                : <div className="w-2 h-2 rounded-full bg-white" />
              }
            </div>
            <span className={`text-sm font-medium ${
              s.done && s.suspicious ? 'text-amber-600' :
              s.done   ? 'text-surface-700' :
              s.active ? 'text-amber-600'   : 'text-surface-400'}`}>
              {s.label}
            </span>
          </div>
        ))}
      </div>

      <p className="text-xs text-surface-400">You'll be notified once your verification is complete.</p>
      {/* Gender note for women-only rides */}
      {profile?.gender === 'female' && (
        <div className="mt-4 bg-pink-50 border border-pink-100 rounded-2xl p-3.5 text-left">
          <p className="text-xs font-bold text-pink-700 mb-1">Women-only rides eligibility</p>
          <p className="text-xs text-pink-600 leading-relaxed">
            Your gender is registered as <strong>Female</strong>. Once verified, you'll be able to book and offer women-only rides. Our admin will confirm your gender matches your college ID during review.
          </p>
        </div>
      )}
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function VerificationPage() {
  const [step,            setStep]            = useState(0);
  const [submitting,      setSubmitting]       = useState(false);
  const [aiStatus,        setAiStatus]         = useState(null);
  const [verificationData, setVerificationData] = useState({
    idFile: null, name: '', college: '', enroll: '', selfieFile: null,
  });
  const toast   = useToast();
  const { user, profile, refreshProfile } = useAuth();

  const handleStep1 = (data) => {
    setVerificationData(prev => ({ ...prev, ...data }));
    setStep(1);
  };

  const handleStep2 = async ({ selfieFile, aiResult }) => {
    if (!user) { toast('Please sign in first', 'error'); return; }
    setSubmitting(true);
    try {
      const profileId = profile?.id ?? user.id;

      // Save AI result to profile before uploading docs
      if (aiResult && aiResult.status !== 'skipped') {
        await saveAICheckResult(profileId, aiResult);
        setAiStatus(aiResult.status);
      }

      await submitVerification(profileId, {
        college:       verificationData.college,
        enrollmentNo:  verificationData.enroll,
        collegeIdFile: verificationData.idFile,
        selfieFile,
        extraData: aiResult?.status === 'suspicious'
          ? { verification_status: 'pending', ai_check_status: 'suspicious' }
          : {},
      });

      // Refresh profile so verification_status shows as 'pending' immediately
      await refreshProfile();
      setStep(2);
      toast('Documents submitted successfully!', 'success');
    } catch (err) {
      toast(err.message || 'Submission failed. Please try again.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-50 flex flex-col items-center pt-20 pb-28 sm:pb-16 px-4">
      <div className="w-full max-w-md">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }} className="text-center mb-8 pt-4">
          <h1 className="text-3xl sm:text-4xl font-black text-surface-950 mb-2">
            Become a Verified Student
          </h1>
          <p className="text-surface-500 text-sm">
            Unlock all features and build trust with co-riders.
          </p>
        </motion.div>

        <StepIndicator currentStep={step} />

        <div className="bg-white rounded-3xl p-6 sm:p-8 card-shadow border border-surface-100">
          <AnimatePresence mode="wait">
            {step === 0 && <StepCollegeID    key="id"     onNext={handleStep1} />}
            {step === 1 && <StepSelfie       key="selfie" onNext={handleStep2} loading={submitting} />}
            {step === 2 && <StepReview       key="review" aiStatus={aiStatus} />}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
