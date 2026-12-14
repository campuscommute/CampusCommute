/**
 * AI Image Verification Service — Sightengine API
 * https://sightengine.com
 *
 * Checks selfie images for:
 *   1. Real human face present (not drawing, AI face, or no face at all)
 *   2. AI-generated image detection (Midjourney, DALL-E, Stable Diffusion)
 *
 * API Keys in .env:
 *   VITE_SIGHTENGINE_API_USER=1930360367
 *   VITE_SIGHTENGINE_API_SECRET=sqBmC9Yxwb9UN9QBYRkJFvotezhR3eYa
 *
 * Also add both to Vercel → Project → Settings → Environment Variables
 */

import { supabase } from '../lib/supabase';

const API_USER   = import.meta.env.VITE_SIGHTENGINE_API_USER   ?? '';
const API_SECRET = import.meta.env.VITE_SIGHTENGINE_API_SECRET ?? '';

export async function checkSelfieWithAI(file) {
  // Keys missing — skip gracefully
  if (!API_USER || !API_SECRET) {
    console.warn('[AI] Keys not set — skipping check');
    return skipped('AI check skipped — add VITE_SIGHTENGINE_API_USER and VITE_SIGHTENGINE_API_SECRET to environment variables.');
  }

  // Must be an image
  if (!file?.type?.startsWith('image/')) {
    return failed('Only image files are accepted for selfie verification.');
  }

  try {
    const form = new FormData();
    form.append('media',      file);
    // 'properties' detects face type (real/fake/drawing)
    // 'genai'      detects AI-generated images
    form.append('models',     'properties,genai');
    form.append('api_user',   API_USER);
    form.append('api_secret', API_SECRET);

    const res = await fetch('https://api.sightengine.com/1.0/check.json', {
      method: 'POST',
      body:   form,
    });

    const raw = await res.text();

    if (!res.ok) {
      console.error('[AI] HTTP error:', res.status, raw);
      return skipped(`AI service returned ${res.status}. Verification will proceed manually.`);
    }

    let data;
    try { data = JSON.parse(raw); }
    catch { return skipped('AI service returned an unreadable response.'); }

    if (data.status !== 'success') {
      const msg = data.error?.message ?? JSON.stringify(data);
      console.error('[AI] API error:', msg);
      return skipped(`AI check failed: ${msg}`);
    }

    console.log('[AI] Full Sightengine response:', JSON.stringify(data, null, 2));

    // ── Face detection ────────────────────────────────────────────────────────
    // Sightengine 'properties' model returns face under data.faces[]
    // Each face has: { x1,y1,x2,y2, type: { ai_generated: 0-1, real: 0-1 } }
    const faces        = data.faces ?? [];
    const faceDetected = faces.length > 0;

    // face.type.real gives confidence it's a real human face photo
    const faceRealScore = faceDetected ? (faces[0]?.type?.real ?? 0) : 0;
    const isRealFace    = faceDetected && faceRealScore >= 0.5;

    // ── AI image detection ────────────────────────────────────────────────────
    // data.type.ai_generated: 0-1 probability the whole image is AI-generated
    const aiGeneratedScore = data.type?.ai_generated ?? 0;
    const isAIGenerated    = aiGeneratedScore > 0.5;

    // ── Decision ──────────────────────────────────────────────────────────────
    if (!faceDetected) {
      return {
        status: 'failed',
        faceDetected: false,
        isRealFace: false,
        isAIGenerated: false,
        faceConfidence: 0,
        detail: 'No face detected in the selfie. Please upload a clear, well-lit photo of your face looking at the camera.',
      };
    }

    if (isAIGenerated) {
      return {
        status: 'suspicious',
        faceDetected: true,
        isRealFace,
        isAIGenerated: true,
        faceConfidence: faceRealScore,
        detail: `Image appears to be AI-generated (${Math.round(aiGeneratedScore * 100)}% confidence). Please upload a real selfie taken by a camera.`,
      };
    }

    if (!isRealFace) {
      return {
        status: 'suspicious',
        faceDetected: true,
        isRealFace: false,
        isAIGenerated: false,
        faceConfidence: faceRealScore,
        detail: `Face does not appear to be a genuine real-time photo (real score: ${Math.round(faceRealScore * 100)}%). Please take a fresh selfie.`,
      };
    }

    return {
      status: 'passed',
      faceDetected: true,
      isRealFace: true,
      isAIGenerated: false,
      faceConfidence: faceRealScore,
      detail: `Real face verified (${Math.round(faceRealScore * 100)}% confidence). AI-generated: No.`,
    };

  } catch (err) {
    console.error('[AI] Network/parse error:', err);
    return skipped('AI check could not complete due to a network error. Verification will proceed manually.');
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
