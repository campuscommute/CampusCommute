/**
 * Vercel Serverless Function: /api/check-selfie
 *
 * Performs TWO checks:
 * 1. Selfie: liveness check — detects AI-generated faces, deepfakes, spoofs
 * 2. College ID: AI-generation check — ensures ID photo is real, not AI-generated
 *
 * Client sends multipart/form-data:
 *   media     — the selfie file (required)
 *   idUrl     — public URL of uploaded college ID (optional, for AI check)
 *
 * Vercel env vars (Secret type, NO VITE_ prefix):
 *   SIGHTENGINE_API_USER   = 1930360367
 *   SIGHTENGINE_API_SECRET = sqBmC9Yxwb9UN9QBYRkJFvotezhR3eYa
 */

import { IncomingForm } from 'formidable';
import fs from 'fs';
import FormData from 'form-data';

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ status: 'error', detail: 'Method not allowed' });

  const API_USER   = process.env.SIGHTENGINE_API_USER   ?? '';
  const API_SECRET = process.env.SIGHTENGINE_API_SECRET ?? '';

  if (!API_USER || !API_SECRET) {
    return res.status(200).json({
      status: 'skipped',
      selfieStatus: 'skipped', idStatus: 'skipped',
      detail: 'AI keys not configured. Add SIGHTENGINE_API_USER and SIGHTENGINE_API_SECRET to Vercel environment variables (Secret type).',
    });
  }

  try {
    // Parse multipart form
    const { fields, files } = await parseForm(req);
    const mediaFile = files.media?.[0] ?? files.media;
    const idUrl     = fields.idUrl?.[0] ?? fields.idUrl ?? null;

    if (!mediaFile) {
      return res.status(200).json({
        status: 'failed',
        detail: 'No selfie image received.',
      });
    }

    // ── CHECK 1: Selfie liveness ──────────────────────────────────────────────
    const selfieResult = await checkLiveness(mediaFile, API_USER, API_SECRET);

    // Clean up temp file
    try { fs.unlinkSync(mediaFile.filepath ?? mediaFile.path); } catch {}

    // If selfie hard-fails (no face, invalid), return immediately
    if (selfieResult.status === 'failed') {
      return res.status(200).json({
        status: 'failed',
        selfieStatus: 'failed',
        idStatus: 'skipped',
        ...selfieResult,
      });
    }

    // ── CHECK 2: College ID — AI-generation detection ─────────────────────────
    let idResult = { status: 'skipped', detail: 'No ID photo provided for checking.' };
    if (idUrl) {
      idResult = await checkIdForAI(idUrl, API_USER, API_SECRET);
    }

    // ── Combine results ───────────────────────────────────────────────────────
    let finalStatus = selfieResult.status;
    let finalDetail = selfieResult.detail;

    if (idResult.status === 'failed') {
      finalStatus = 'failed';
      finalDetail = `College ID check failed: ${idResult.detail}`;
    } else if (idResult.status === 'suspicious') {
      finalStatus = 'suspicious';
      finalDetail = `${selfieResult.detail} | ID check: ${idResult.detail}`;
    } else if (selfieResult.status === 'suspicious') {
      finalDetail = selfieResult.detail;
    } else if (selfieResult.status === 'passed' && (idResult.status === 'passed' || idResult.status === 'skipped')) {
      finalStatus = 'passed';
      finalDetail = `Selfie verified. ${idResult.status === 'passed' ? 'College ID appears genuine.' : ''}`.trim();
    }

    return res.status(200).json({
      status: finalStatus,
      faceDetected:    selfieResult.faceDetected,
      isRealFace:      selfieResult.isRealFace,
      isAIGenerated:   selfieResult.isAIGenerated || idResult.isAIGenerated,
      faceConfidence:  selfieResult.livenessScore,
      livenessScore:   selfieResult.livenessScore,
      rejectionReason: selfieResult.rejectionReason,
      selfieStatus:    selfieResult.status,
      idStatus:        idResult.status,
      idDetail:        idResult.detail,
      detail:          finalDetail,
    });

  } catch (err) {
    console.error('[check-selfie] Error:', err.message);
    return res.status(200).json({
      status: 'skipped',
      detail: 'AI check could not complete. Verification will proceed manually.',
    });
  }
}

// ── Check selfie using liveness model ────────────────────────────────────────
async function checkLiveness(mediaFile, apiUser, apiSecret) {
  const form = new FormData();
  form.append('media',      fs.createReadStream(mediaFile.filepath ?? mediaFile.path),
                            mediaFile.originalFilename ?? 'selfie.jpg');
  form.append('models',     'liveness');
  form.append('api_user',   apiUser);
  form.append('api_secret', apiSecret);

  const response = await fetch('https://api.sightengine.com/1.0/check.json', {
    method: 'POST', headers: form.getHeaders(), body: form,
  });

  const raw = await response.text();
  console.log('[liveness]', raw.slice(0, 300));

  if (!response.ok) return { status: 'skipped', faceDetected: null, isRealFace: null, isAIGenerated: null, livenessScore: null, rejectionReason: '', detail: `Sightengine error ${response.status}` };

  let data;
  try { data = JSON.parse(raw); } catch { return { status: 'skipped', faceDetected: null, isRealFace: null, isAIGenerated: null, livenessScore: null, rejectionReason: '', detail: 'Parse error' }; }

  if (data.status !== 'success') return { status: 'skipped', faceDetected: null, isRealFace: null, isAIGenerated: null, livenessScore: null, rejectionReason: '', detail: data.error?.message ?? 'API error' };

  const liveness        = data.liveness ?? {};
  const livenessScore   = typeof liveness.score === 'number' ? liveness.score : null;
  const rejectionReason = liveness.rejection_reason ?? '';
  const faceDetected    = rejectionReason !== 'no_face' && rejectionReason !== 'invalid_face';
  const isAIGenerated   = rejectionReason === 'ai_generated' || rejectionReason === 'deepfake';
  const isLive          = livenessScore !== null && livenessScore >= 0.5 && rejectionReason === '';

  if (!faceDetected || rejectionReason === 'no_face') return { status: 'failed', faceDetected: false, isRealFace: false, isAIGenerated: false, livenessScore, rejectionReason, detail: 'No human face detected. Take a clear selfie facing the camera.' };
  if (rejectionReason === 'invalid_face') return { status: 'failed', faceDetected: false, isRealFace: false, isAIGenerated: false, livenessScore, rejectionReason, detail: 'Face unclear or too far. Move closer in good lighting.' };
  if (rejectionReason === 'too_many_faces') return { status: 'failed', faceDetected: true, isRealFace: false, isAIGenerated: false, livenessScore, rejectionReason, detail: 'Multiple faces detected. Only your face should be visible.' };
  if (isAIGenerated) return { status: 'suspicious', faceDetected: true, isRealFace: false, isAIGenerated: true, livenessScore, rejectionReason, detail: 'AI-generated or deepfake face detected. Take a real live selfie.' };
  if (rejectionReason === 'spoof' || rejectionReason === 'recapture') return { status: 'suspicious', faceDetected: true, isRealFace: false, isAIGenerated: false, livenessScore, rejectionReason, detail: 'Spoofing attempt detected. Take a fresh live selfie.' };
  if (!isLive && livenessScore !== null) return { status: 'suspicious', faceDetected: true, isRealFace: false, isAIGenerated: false, livenessScore, rejectionReason, detail: `Low liveness (${Math.round(livenessScore * 100)}%). This may not be a live photo.` };

  return { status: 'passed', faceDetected: true, isRealFace: true, isAIGenerated: false, livenessScore, rejectionReason: '', detail: `Live selfie verified (${Math.round(livenessScore * 100)}% liveness).` };
}

// ── Check college ID photo for AI-generation using genai model ───────────────
async function checkIdForAI(idUrl, apiUser, apiSecret) {
  try {
    const params = new URLSearchParams({
      url:        idUrl,
      models:     'genai',
      api_user:   apiUser,
      api_secret: apiSecret,
    });

    const response = await fetch(`https://api.sightengine.com/1.0/check.json?${params}`);
    const raw = await response.text();
    console.log('[id-check]', raw.slice(0, 300));

    if (!response.ok) return { status: 'skipped', isAIGenerated: false, detail: 'ID check service unavailable.' };

    let data;
    try { data = JSON.parse(raw); } catch { return { status: 'skipped', isAIGenerated: false, detail: 'ID check parse error.' }; }

    if (data.status !== 'success') return { status: 'skipped', isAIGenerated: false, detail: data.error?.message ?? 'ID check API error.' };

    const aiScore       = data.type?.ai_generated ?? 0;
    const isAIGenerated = aiScore > 0.5;

    if (isAIGenerated) {
      return { status: 'suspicious', isAIGenerated: true, detail: `College ID appears AI-generated (${Math.round(aiScore * 100)}% confidence). Upload a photo of your real physical ID.` };
    }

    return { status: 'passed', isAIGenerated: false, detail: `College ID appears genuine (AI score: ${Math.round(aiScore * 100)}%).` };

  } catch (err) {
    return { status: 'skipped', isAIGenerated: false, detail: 'ID check failed: ' + err.message };
  }
}

// ── Parse multipart form ──────────────────────────────────────────────────────
function parseForm(req) {
  return new Promise((resolve, reject) => {
    const form = new IncomingForm({ keepExtensions: true, maxFileSize: 10 * 1024 * 1024 });
    form.parse(req, (err, fields, files) => {
      if (err) reject(err);
      else resolve({ fields, files });
    });
  });
}
