import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, Camera, CheckCircle, Clock,
  GraduationCap, Loader, Lock, Shield, Upload, X
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../components/ui/Button';
import { useToast } from '../components/ui/Toast';
import { supabase } from '../lib/supabase';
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
              <motion.div animate={{ scale: active ? 1.08 : 1 }} transition={{ duration: 0.3 }}
                className={`w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-sm transition-all duration-300
                  ${done ? 'bg-brand-600 text-white shadow-sm' : active ? 'bg-brand-600 text-white shadow-md ring-4 ring-brand-100' : 'bg-surface-100 text-surface-400'}`}>
                {done ? <CheckCircle size={18} /> : step.icon}
              </motion.div>
              <span className={`text-[11px] font-semibold mt-1.5 text-center ${active ? 'text-brand-600' : done ? 'text-surface-600' : 'text-surface-300'}`}>
                {step.label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div className="mt-5 mx-1 w-8 sm:w-12">
                <motion.div className="h-0.5 w-full"
                  animate={{ backgroundColor: done ? '#4a51e8' : '#e4e8f2' }}
                  transition={{ duration: 0.4 }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Camera / Upload zone ─────────────────────────────────────────────────────
function ImageCapture({ label, hint, uploaded, preview, onCapture, onRemove, accept = 'image/*', cameraLabel = 'Take Photo' }) {
  const fileRef   = useRef(null);
  const cameraRef = useRef(null);

  return (
    <div className="space-y-3">
      {preview ? (
        <div className="relative rounded-3xl overflow-hidden border-2 border-green-400">
          <img src={preview} alt="preview" className="w-full h-48 object-cover" />
          <button onClick={onRemove}
            className="absolute top-2 right-2 w-8 h-8 bg-white/90 rounded-full flex items-center justify-center shadow-md hover:bg-white transition-colors">
            <X size={15} className="text-surface-700" />
          </button>
          <div className="absolute bottom-2 left-2 bg-green-500/90 text-white text-xs font-bold px-2.5 py-1 rounded-full flex items-center gap-1">
            <CheckCircle size={11} /> Captured
          </div>
        </div>
      ) : (
        <div className="border-2 border-dashed border-surface-200 rounded-3xl bg-surface-50 p-6 text-center">
          <Upload size={28} className="text-surface-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-surface-600 mb-1">{label}</p>
          <p className="text-xs text-surface-400">{hint}</p>
        </div>
      )}

      {/* Two buttons: camera and upload */}
      <div className="grid grid-cols-2 gap-2">
        {/* Camera capture */}
        <input ref={cameraRef} type="file" accept="image/*" capture="environment"
          className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onCapture(f); }} />
        <button onClick={() => cameraRef.current?.click()}
          className="flex items-center justify-center gap-2 py-2.5 rounded-2xl bg-brand-50 border border-brand-100 text-brand-700 text-sm font-semibold hover:bg-brand-100 transition-colors">
          <Camera size={16} /> {cameraLabel}
        </button>

        {/* File upload */}
        <input ref={fileRef} type="file" accept={accept}
          className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onCapture(f); }} />
        <button onClick={() => fileRef.current?.click()}
          className="flex items-center justify-center gap-2 py-2.5 rounded-2xl bg-surface-50 border border-surface-200 text-surface-700 text-sm font-semibold hover:bg-surface-100 transition-colors">
          <Upload size={16} /> Upload
        </button>
      </div>
    </div>
  );
}

// ─── AI result banner ─────────────────────────────────────────────────────────
function AIResultBanner({ result }) {
  if (!result || result.status === 'skipped') return null;
  const cfg = {
    passed:     { bg: 'bg-green-50 border-green-200', text: 'text-green-700', icon: <CheckCircle size={15} className="text-green-500 flex-shrink-0" /> },
    suspicious: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', icon: <AlertTriangle size={15} className="text-amber-500 flex-shrink-0" /> },
    failed:     { bg: 'bg-red-50 border-red-200',     text: 'text-red-700',   icon: <X size={15} className="text-red-500 flex-shrink-0" /> },
  }[result.status] ?? { bg: 'bg-surface-50 border-surface-200', text: 'text-surface-600', icon: null };

  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
      className={`flex items-start gap-2.5 p-3.5 rounded-2xl border mt-3 ${cfg.bg}`}>
      {cfg.icon}
      <div className="min-w-0">
        <p className={`text-xs font-bold ${cfg.text}`}>
          {result.status === 'passed' ? 'AI Verification Passed' :
           result.status === 'suspicious' ? 'Image Flagged for Review' : 'Verification Failed'}
        </p>
        <p className={`text-xs mt-0.5 ${cfg.text} opacity-80`}>{result.detail}</p>
        {result.faceMatchScore != null && (
          <p className={`text-xs mt-0.5 ${cfg.text} opacity-70`}>
            Face match with ID: {Math.round(result.faceMatchScore * 100)}%
            {result.faceMatchPassed ? ' — Match confirmed' : ' — Match failed'}
          </p>
        )}
      </div>
    </motion.div>
  );
}

// ─── Step 1: College ID ───────────────────────────────────────────────────────
function StepCollegeID({ onNext }) {
  const [idFile,   setIdFile]   = useState(null);
  const [preview,  setPreview]  = useState(null);
  const [name,     setName]     = useState('');
  const [college,  setCollege]  = useState('');
  const [enroll,   setEnroll]   = useState('');

  const inputClass = `w-full px-4 py-3 rounded-2xl bg-surface-50 border border-surface-100
    text-surface-900 font-medium text-sm placeholder:text-surface-300
    focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-300 transition-all`;

  const handleCapture = (file) => {
    setIdFile(file);
    setPreview(URL.createObjectURL(file));
  };

  return (
    <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.3 }}>
      <h2 className="text-2xl font-black text-surface-950 mb-1 text-center">Upload College ID</h2>
      <p className="text-surface-500 text-sm text-center mb-6">
        Take a live photo or upload your college ID card
      </p>

      <ImageCapture
        label="College ID Card"
        hint="Take a live photo of your physical ID card"
        uploaded={!!idFile}
        preview={preview}
        onCapture={handleCapture}
        onRemove={() => { setIdFile(null); setPreview(null); }}
        accept="image/jpeg,image/png,image/webp"
        cameraLabel="Scan ID"
      />

      <div className="grid gap-4 mt-5">
        <div>
          <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">Full Name (as on ID)</label>
          <input className={inputClass} placeholder="Your full name" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-surface-500 mb-1.5 pl-1">College</label>
          <select className={`${inputClass} cursor-pointer`} value={college} onChange={e => setCollege(e.target.value)}>
            <option value="">Select college</option>
            {['GNIOT','DTU','Jamia Millia Islamia','IIT Delhi','JNU','IGNOU','Amity University','IP University','NSUT','Other'].map(c => (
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
        onClick={() => onNext({ idFile, name, college, enroll, preview })}>
        Continue
      </Button>
    </motion.div>
  );
}

// ─── Step 2: Selfie + AI check ────────────────────────────────────────────────
function StepSelfie({ onNext, loading, idImageUrl }) {
  const [selfieFile, setSelfieFile] = useState(null);
  const [preview,    setPreview]    = useState(null);
  const [checking,   setChecking]   = useState(false);
  const [aiResult,   setAiResult]   = useState(null);

  const handleCapture = async (file) => {
    if (!file.type.startsWith('image/')) {
      setAiResult({ status: 'failed', detail: 'Please use an image file (JPG or PNG).', faceDetected: false, isRealFace: false, isAIGenerated: false, faceConfidence: 0 });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setAiResult({ status: 'failed', detail: 'Image too large. Please use a photo under 10MB.', faceDetected: false, isRealFace: false, isAIGenerated: false, faceConfidence: 0 });
      return;
    }
    setSelfieFile(file);
    setPreview(URL.createObjectURL(file));
    setAiResult(null);
    setChecking(true);
    try {
      const result = await checkSelfieWithAI(file, idImageUrl);
      setAiResult(result);
    } catch {
      setAiResult({ status: 'skipped', detail: 'AI check unavailable. Admin will review manually.', faceDetected: null, isRealFace: null, isAIGenerated: null, faceConfidence: null });
    } finally {
      setChecking(false);
    }
  };

  const isBlocked = aiResult?.status === 'failed' || aiResult?.status === 'suspicious';

  return (
    <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.3 }}>
      <h2 className="text-2xl font-black text-surface-950 mb-1 text-center">Take a Selfie</h2>
      <p className="text-surface-500 text-sm text-center mb-6">
        A live selfie of your face — must match your college ID
      </p>

      <ImageCapture
        label="Your Selfie"
        hint="Take a live photo of your face using front camera"
        uploaded={!!selfieFile && !isBlocked}
        preview={!isBlocked ? preview : null}
        onCapture={handleCapture}
        onRemove={() => { setSelfieFile(null); setPreview(null); setAiResult(null); }}
        accept="image/jpeg,image/png,image/webp"
        cameraLabel="Take Selfie"
      />

      {/* AI checking */}
      {checking && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          className="flex items-center gap-2.5 mt-3 p-3.5 rounded-2xl bg-brand-50 border border-brand-100">
          <Loader size={15} className="text-brand-500 animate-spin flex-shrink-0" />
          <div>
            <p className="text-xs font-bold text-brand-700">Analysing image with AI…</p>
            <p className="text-xs text-brand-500 mt-0.5">
              {idImageUrl ? 'Checking face, authenticity, and matching with ID photo' : 'Checking face authenticity'}
            </p>
          </div>
        </motion.div>
      )}

      <AIResultBanner result={aiResult} />

      {/* Requirements */}
      <div className="mt-4 bg-surface-50 rounded-2xl p-4 border border-surface-100">
        <p className="text-xs font-semibold text-surface-600 mb-2">Requirements</p>
        <ul className="space-y-1.5">
          {[
            'Take a live selfie — not a photo of a photo',
            'Real face only — no AI-generated images',
            'Face must match your college ID photo',
            'Good lighting, no sunglasses or hats',
          ].map(tip => (
            <li key={tip} className="flex items-start gap-2 text-xs text-surface-500">
              <CheckCircle size={12} className="text-green-500 mt-0.5 flex-shrink-0" />
              {tip}
            </li>
          ))}
        </ul>
      </div>

      {aiResult?.status === 'suspicious' && (
        <div className="mt-3 p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
          <p className="text-xs font-bold text-amber-700 mb-1">Image flagged — please retake</p>
          <p className="text-xs text-amber-700 leading-relaxed">
            {aiResult.detail} Tap "Take Selfie" or "Upload" above to try again with a clearer photo.
          </p>
        </div>
      )}

      <Button fullWidth size="lg" className="mt-5"
        disabled={!selfieFile || isBlocked || checking}
        loading={loading}
        onClick={() => onNext({ selfieFile, aiResult })}>
        {aiResult?.status === 'failed'     ? 'Please Retake Selfie' :
         aiResult?.status === 'suspicious' ? 'Please Retake Selfie' :
         aiResult?.status === 'passed'     ? 'Submit — Verified ✓'  :
         'Submit for Review'}
      </Button>
    </motion.div>
  );
}

// ─── Step 3: Result ───────────────────────────────────────────────────────────
function StepReview({ aiStatus, profile }) {
  const navigate    = useNavigate();
  const isApproved  = aiStatus === 'passed';
  const isSuspicious = aiStatus === 'suspicious';

  return (
    <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }} transition={{ type: 'spring', stiffness: 280, damping: 22 }}
      className="text-center">
      <div className="flex justify-center mb-6">
        <div className="relative">
          <motion.div
            className={`w-24 h-24 rounded-3xl flex items-center justify-center ${isApproved ? 'bg-green-50' : 'bg-brand-50'}`}
            animate={isApproved ? { scale: [1, 1.05, 1] } : { rotate: [0, 5, -5, 0] }}
            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}>
            {isApproved
              ? <CheckCircle size={48} className="text-green-500" />
              : <GraduationCap size={44} className="text-brand-600" />
            }
          </motion.div>
          <motion.div
            className={`absolute -top-1 -right-1 w-8 h-8 rounded-full border-2 border-white flex items-center justify-center shadow-sm
              ${isApproved ? 'bg-green-500' : isSuspicious ? 'bg-amber-500' : 'bg-amber-400'}`}
            animate={{ scale: [1, 1.2, 1] }} transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}>
            {isApproved
              ? <CheckCircle size={14} className="text-white" />
              : <Clock size={14} className="text-white" />
            }
          </motion.div>
        </div>
      </div>

      <h2 className="text-2xl font-black text-surface-950 mb-2">
        {isApproved ? 'You\'re Verified! 🎉' : isSuspicious ? 'Under Manual Review' : 'Verification Submitted'}
      </h2>
      <p className="text-surface-500 mb-6 max-w-xs mx-auto leading-relaxed text-sm">
        {isApproved
          ? 'AI confirmed your identity. Your account is now fully verified — you can book and offer rides.'
          : isSuspicious
          ? 'Your selfie was flagged by AI. An admin will manually review your documents shortly.'
          : 'We\'ll review your documents. This usually takes under 30 minutes.'}
      </p>

      {/* Status steps */}
      <div className="bg-surface-50 rounded-2xl p-5 text-left mb-5 border border-surface-100">
        {[
          { label: 'Documents received',       done: true                },
          { label: 'AI image analysis',         done: true, suspicious: isSuspicious, approved: isApproved },
          { label: isApproved ? 'Auto-approved by AI' : 'Admin review', done: isApproved, active: !isApproved },
          { label: 'Account verified',          done: isApproved         },
        ].map((s, i) => (
          <div key={i} className="flex items-center gap-3 py-2">
            <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 ${
              s.approved ? 'bg-green-500' :
              s.done && s.suspicious ? 'bg-amber-400' :
              s.done ? 'bg-green-500' :
              s.active ? 'bg-amber-400 animate-pulse' : 'bg-surface-200'
            }`}>
              {s.approved || (s.done && !s.suspicious)
                ? <CheckCircle size={12} className="text-white" />
                : s.done && s.suspicious
                ? <AlertTriangle size={10} className="text-white" />
                : <div className="w-2 h-2 rounded-full bg-white" />}
            </div>
            <span className={`text-sm font-medium ${
              s.approved ? 'text-green-700' :
              s.done && s.suspicious ? 'text-amber-600' :
              s.done ? 'text-surface-700' :
              s.active ? 'text-amber-600' : 'text-surface-400'}`}>
              {s.label}
            </span>
          </div>
        ))}
      </div>

      {isApproved && (
        <Button fullWidth onClick={() => navigate('/find-ride')} icon={<CheckCircle size={16} />}>
          Start using UniCommute
        </Button>
      )}
      {!isApproved && (
        <>
          <div className="bg-surface-50 border border-surface-100 rounded-2xl p-4 mb-4 flex items-start gap-3 text-left">
            <Lock size={16} className="text-surface-400 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-surface-500 leading-relaxed">
              Verification is locked while under review. Contact support if you need help.
            </p>
          </div>
          {profile?.gender === 'female' && (
            <div className="bg-pink-50 border border-pink-100 rounded-2xl p-3.5 text-left">
              <p className="text-xs font-bold text-pink-700 mb-0.5">Women-only rides eligibility</p>
              <p className="text-xs text-pink-600 leading-relaxed">
                Once verified, you can book and offer women-only rides.
              </p>
            </div>
          )}
        </>
      )}
    </motion.div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function VerificationPage() {
  const toast   = useToast();
  const { user, profile, refreshProfile } = useAuth();

  // If already submitted/approved, lock the form
  const verificationStatus = profile?.verification_status;
  const isLocked = verificationStatus === 'pending' || verificationStatus === 'approved';

  const [step,             setStep]             = useState(0);
  const [submitting,       setSubmitting]        = useState(false);
  const [aiStatus,         setAiStatus]          = useState(null);
  const [uploadedIdUrl,    setUploadedIdUrl]     = useState(null); // URL after Step 1 upload
  const [verificationData, setVerificationData]  = useState({
    idFile: null, idPreview: null, name: '', college: '', enroll: '', selfieFile: null,
  });

  if (isLocked) {
    return (
      <div className="min-h-screen bg-surface-50 flex flex-col items-center pt-20 pb-28 px-4">
        <div className="w-full max-w-md mt-8">
          <div className="bg-white rounded-3xl p-8 card-shadow border border-surface-100 text-center">
            <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 ${verificationStatus === 'approved' ? 'bg-green-50' : 'bg-brand-50'}`}>
              {verificationStatus === 'approved'
                ? <CheckCircle size={32} className="text-green-500" />
                : <Lock size={32} className="text-brand-500" />
              }
            </div>
            <h2 className="text-2xl font-black text-surface-950 mb-2">
              {verificationStatus === 'approved' ? '✅ Verified Student' : 'Verification Under Review'}
            </h2>
            <p className="text-surface-500 text-sm leading-relaxed">
              {verificationStatus === 'approved'
                ? 'Your identity has been verified. You have full access to all UniCommute features.'
                : 'Your documents have been submitted and are being reviewed. This usually takes under 30 minutes.'}
            </p>
            {verificationStatus === 'pending' && (
              <div className="mt-5 bg-surface-50 border border-surface-100 rounded-2xl p-3.5 flex items-center gap-2.5">
                <Lock size={14} className="text-surface-400 flex-shrink-0" />
                <p className="text-xs text-surface-500 text-left">
                  Verification is locked while under review. Contact support if you need help.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const handleStep1 = async (data) => {
    setVerificationData(prev => ({ ...prev, ...data, idPreview: data.preview }));
    // Pre-upload the college ID so we have a URL for AI comparison on Step 2
    if (data.idFile && user) {
      try {
        const authUid = user.id;
        const ext  = data.idFile.name.split('.').pop();
        const path = `college-ids/${authUid}-${Date.now()}.${ext}`;
        const { error } = await supabase.storage
          .from('campus-commute')
          .upload(path, data.idFile, { upsert: true });
        if (!error) {
          const { data: urlData } = supabase.storage
            .from('campus-commute')
            .getPublicUrl(path);
          setUploadedIdUrl(urlData.publicUrl);
        }
      } catch {
        // Non-fatal — AI check will proceed without ID comparison
      }
    }
    setStep(1);
  };

  const handleStep2 = async ({ selfieFile, aiResult }) => {
    if (!user) { toast('Please sign in first', 'error'); return; }
    setSubmitting(true);
    try {
      const profileId = profile?.id ?? user.id;

      // Save AI result to profile columns first
      if (aiResult && aiResult.status !== 'skipped') {
        await saveAICheckResult(profileId, aiResult);
      }
      setAiStatus(aiResult?.status ?? 'skipped');

      // submitVerification now receives aiResult and auto-approves when passed
      const updated = await submitVerification(profileId, {
        college:       verificationData.college,
        enrollmentNo:  verificationData.enroll,
        collegeIdFile: verificationData.idFile,
        selfieFile,
        aiResult,
      });

      await refreshProfile();
      setStep(2);

      if (aiResult?.status === 'passed') {
        toast('✅ Identity verified automatically!', 'success');
      } else {
        toast('Documents submitted for review', 'success');
      }
    } catch (err) {
      toast(err.message || 'Submission failed. Please try again.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Use the pre-uploaded ID URL for AI comparison (available after Step 1 upload)
  const idImageUrl = uploadedIdUrl ?? profile?.college_id_url ?? null;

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
            {step === 1 && <StepSelfie       key="selfie" onNext={handleStep2} loading={submitting} idImageUrl={idImageUrl} />}
            {step === 2 && <StepReview       key="review" aiStatus={aiStatus} profile={profile} />}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
