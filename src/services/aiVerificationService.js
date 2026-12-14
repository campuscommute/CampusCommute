/**
 * AI Image Verification Service
 *
 * Calls the Supabase Edge Function 'check-selfie' which proxies to Sightengine.
 * API keys are stored as Supabase secrets — never exposed to the browser.
 *
 * To deploy the edge function:
 *   supabase functions deploy check-selfie
 *
 * To set the secrets (run once):
 *   supabase secrets set SIGHTENGINE_API_USER=1930360367
 *   supabase secrets set SIGHTENGINE_API_SECRET=sqBmC9Yxwb9UN9QBYRkJFvotezhR3eYa
 */

import { supabase } from '../lib/supabase';

export async function checkSelfieWithAI(file) {
  if (!file?.type?.startsWith('image/')) {
    return failed('Only image files are accepted for selfie verification.');
  }

  try {
    // Send image to the Edge Function — API keys stay server-side
    const form = new FormData();
    form.append('image', file, file.name);

    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token ?? '';

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const anonKey     = import.meta.env.VITE_SUPABASE_ANON_KEY;

    const res = await fetch(`${supabaseUrl}/functions/v1/check-selfie`, {
      method:  'POST',
      headers: {
        'Authorization': `Bearer ${token || anonKey}`,
        'apikey':        anonKey,
      },
      body: form,
    });

    if (!res.ok) {
      const txt = await res.text();
      console.warn('[AI] Edge function error:', res.status, txt);
      return skipped(`AI service unavailable (${res.status}). Verification will proceed manually.`);
    }

    const result = await res.json();

    // Edge function already returns the parsed result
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
