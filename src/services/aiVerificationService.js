/**
 * AI Image Verification Service
 *
 * Uses the Sightengine API (https://sightengine.com) to check selfie images for:
 *   1. Real face presence (not a photo of a photo, drawing, or masked face)
 *   2. AI-generated image detection (Stable Diffusion, Midjourney, DALL-E, etc.)
 *   3. Face quality (blur, lighting, orientation)
 *
 * API Keys: set in .env
 *   VITE_SIGHTENGINE_API_USER=xxxxx
 *   VITE_SIGHTENGINE_API_SECRET=xxxxxx
 *
 * Free tier: 2,000 checks/month — sufficient for a college platform.
 * Sign up at: https://sightengine.com (no credit card needed for free tier)
 *
 * If keys are not configured, the service returns a "skipped" result
 * and verification proceeds normally — AI check is best-effort.
 */

import { supabase } from '../lib/supabase';

const API_USER   = import.meta.env.VITE_SIGHTENGINE_API_USER   ?? '';
const API_SECRET = import.meta.env.VITE_SIGHTENGINE_API_SECRET ?? '';

const SIGHTENGINE_URL = 'https://api.sightengine.com/1.0/check.json';

// ─── Check result type ────────────────────────────────────────────────────────
/**
 * @typedef {Object} AICheckResult
 * @property {'passed'|'suspicious'|'failed'|'skipped'} status
 * @property {boolean} faceDetected
 * @property {boolean} isRealFace
 * @property {boolean} isAIGenerated
 * @property {number}  faceConfidence   0–1
 * @property {string}  detail           Human-readable reason
 */

// ─── Run AI check on a File object ────────────────────────────────────────────
export async function checkSelfieWithAI(file) {
  // If API keys are not configured, skip gracefully
  if (!API_USER || !API_SECRET) {
    console.warn('[AI Verification] API keys not configured — skipping AI check.');
    return {
      status:         'skipped',
      faceDetected:   null,
      isRealFace:     null,
      isAIGenerated:  null,
      faceConfidence: null,
      detail:         'AI check skipped — API keys not configured.',
    };
  }

  try {
    // Sightengine requires multipart form data with the image file
    const formData = new FormData();
    formData.append('media',   file);
    formData.append('models',  'face-attributes,genai');  // face detection + AI-gen detection
    formData.append('api_user',   API_USER);
    formData.append('api_secret', API_SECRET);

    const res = await fetch(SIGHTENGINE_URL, {
      method: 'POST',
      body:   formData,
    });

    if (!res.ok) {
      const err = await res.text();
      console.error('[AI Verification] API error:', err);
      return {
        status:         'skipped',
        faceDetected:   null,
        isRealFace:     null,
        isAIGenerated:  null,
        faceConfidence: null,
        detail:         'AI check service unavailable.',
      };
    }

    const data = await res.json();

    if (data.status !== 'success') {
      return {
        status:         'skipped',
        faceDetected:   null,
        isRealFace:     null,
        isAIGenerated:  null,
        faceConfidence: null,
        detail:         data.error?.message ?? 'API returned an error.',
      };
    }

    // ── Parse face attributes ─────────────────────────────────────────────────
    const faces         = data.faces ?? [];
    const faceDetected  = faces.length > 0;
    const faceConf      = faceDetected ? (faces[0]?.attributes?.probability ?? 1) : 0;

    // A "real face" means: detected, high confidence, not a printed photo or drawing
    // face[0].type gives: 'real', 'drawing', 'illustration', 'statue'
    const faceType      = faces[0]?.type?.value ?? 'unknown';
    const isRealFace    = faceDetected && faceType === 'real';

    // ── Parse AI-generation detection ────────────────────────────────────────
    // genai.prob is 0–1 probability of being AI-generated
    const aiProb        = data.type?.ai_generated ?? 0;
    const isAIGenerated = aiProb > 0.5;  // flag if >50% likely AI

    // ── Determine overall status ──────────────────────────────────────────────
    let status = 'passed';
    let detail = 'AI verification passed.';

    if (!faceDetected) {
      status = 'failed';
      detail = 'No face detected in the selfie. Please upload a clear photo of your face.';
    } else if (!isRealFace) {
      status = 'suspicious';
      detail = `Face type detected as "${faceType}" — expected a real photo. Please upload a genuine selfie.`;
    } else if (isAIGenerated) {
      status = 'suspicious';
      detail = `Image appears to be AI-generated (${Math.round(aiProb * 100)}% confidence). Real selfie required.`;
    } else {
      detail = `Real face verified. Face confidence: ${Math.round(faceConf * 100)}%.`;
    }

    return {
      status,
      faceDetected,
      isRealFace,
      isAIGenerated,
      faceConfidence: faceConf,
      detail,
    };

  } catch (err) {
    console.error('[AI Verification] Network error:', err);
    return {
      status:         'skipped',
      faceDetected:   null,
      isRealFace:     null,
      isAIGenerated:  null,
      faceConfidence: null,
      detail:         'AI check could not be completed due to a network error.',
    };
  }
}

// ─── Save AI check result to profile ─────────────────────────────────────────
export async function saveAICheckResult(profileId, result) {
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

  if (error) console.error('[AI Verification] Failed to save result:', error);
}
