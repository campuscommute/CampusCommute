/**
 * AI Image Verification — calls /api/check-selfie (Vercel serverless)
 * Keys stay server-side. Also does face comparison when ID URL is available.
 */

import { supabase } from '../lib/supabase';

export async function checkSelfieWithAI(selfieFile, idImageUrl = null) {
  if (!selfieFile?.type?.startsWith('image/')) {
    return failed('Only image files are accepted.');
  }

  try {
    const form = new FormData();
    form.append('media', selfieFile, selfieFile.name);
    form.append('models', 'properties,genai');

    // Pass ID image URL as query param for face comparison
    const url = idImageUrl
      ? `/api/check-selfie?idUrl=${encodeURIComponent(idImageUrl)}`
      : '/api/check-selfie';

    const res = await fetch(url, { method: 'POST', body: form });

    if (!res.ok) {
      return skipped(`AI service unavailable (${res.status}). Verification will proceed manually.`);
    }

    const result = await res.json();
    return {
      status:         result.status         ?? 'skipped',
      faceDetected:   result.faceDetected   ?? null,
      isRealFace:     result.isRealFace     ?? null,
      isAIGenerated:  result.isAIGenerated  ?? null,
      faceConfidence: result.faceConfidence ?? null,
      faceMatchScore: result.faceMatchScore ?? null,
      faceMatchPassed: result.faceMatchPassed ?? null,
      detail:         result.detail         ?? 'AI check complete.',
    };
  } catch (err) {
    console.error('[AI] Error:', err);
    return skipped('AI check could not complete. Verification will proceed manually.');
  }
}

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
  if (error) console.error('[AI] Save failed:', error.message);
}

const skipped = (detail) => ({
  status: 'skipped', faceDetected: null, isRealFace: null,
  isAIGenerated: null, faceConfidence: null,
  faceMatchScore: null, faceMatchPassed: null, detail,
});

const failed = (detail) => ({
  status: 'failed', faceDetected: false, isRealFace: false,
  isAIGenerated: false, faceConfidence: 0,
  faceMatchScore: null, faceMatchPassed: null, detail,
});
