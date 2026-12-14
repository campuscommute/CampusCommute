/**
 * AI Image Verification Service
 *
 * Calls /api/check-selfie — a Vercel serverless function that proxies to Sightengine.
 * API keys are stored as Vercel environment variables (Secret type, no VITE_ prefix).
 * Keys never reach the browser bundle.
 *
 * Add to Vercel → Settings → Environment Variables:
 *   Key:   SIGHTENGINE_API_USER      Value: 1930360367         Type: Secret
 *   Key:   SIGHTENGINE_API_SECRET    Value: sqBmC9Yxwb9UN9...  Type: Secret
 *   Environments: Production, Preview, Development (all three)
 */

import { supabase } from '../lib/supabase';

export async function checkSelfieWithAI(file) {
  if (!file?.type?.startsWith('image/')) {
    return failed('Only image files are accepted for selfie verification.');
  }

  try {
    // Build the same multipart form the Sightengine API expects
    // but send it to our own /api/check-selfie endpoint which adds the keys
    const form = new FormData();
    form.append('media',      file, file.name);
    form.append('models',     'properties,genai');
    // api_user and api_secret are added SERVER-SIDE by the Vercel function

    const res = await fetch('/api/check-selfie', {
      method: 'POST',
      body:   form,
      // No Authorization header needed — it's our own API route
    });

    if (!res.ok) {
      console.warn('[AI] /api/check-selfie returned', res.status);
      return skipped(`AI service unavailable (${res.status}). Verification will proceed manually.`);
    }

    const result = await res.json();

    return {
      status:         result.status         ?? 'skipped',
      faceDetected:   result.faceDetected   ?? null,
      isRealFace:     result.isRealFace     ?? null,
      isAIGenerated:  result.isAIGenerated  ?? null,
      faceConfidence: result.faceConfidence ?? null,
      detail:         result.detail         ?? 'AI check complete.',
    };

  } catch (err) {
    console.error('[AI] Network error:', err);
    return skipped('AI check could not complete. Verification will proceed manually.');
  }
}

// ─── Save AI check result to profile ─────────────────────────────────────────
export async function saveAICheckResult(profileId, result) {
  if (!profileId) return;
  const { error } = await supabase
    .from('profiles')
    .update({
      ai_face_detected:   result.faceDetected,
      ai_is_real_face:    result.isRealFace,
      ai_is_ai_generated: result.isAIGenerated,
      ai_face_confidence: result.faceConfidence,
      ai_check_status:    result.status === 'skipped' ? 'unchecked' : result.status,
      ai_check_detail:    result.detail,
      ai_checked_at:      new Date().toISOString(),
    })
    .eq('id', profileId);
  if (error) console.error('[AI] Failed to save result:', error.message);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const skipped = (detail) => ({
  status: 'skipped', faceDetected: null, isRealFace: null,
  isAIGenerated: null, faceConfidence: null, detail,
});

const failed = (detail) => ({
  status: 'failed', faceDetected: false, isRealFace: false,
  isAIGenerated: false, faceConfidence: 0, detail,
});
