/**
 * Vercel Serverless Function: /api/check-selfie
 *
 * TWO independent checks:
 *
 *  1. SELFIE  — uses models=genai,face
 *     - genai  → score 0-1 for AI-generated probability (MidJourney, SD, DALL-E, StyleGAN etc.)
 *     - face   → confirms a real human face is present
 *     → REJECT if ai_generated > 0.35 OR no face found
 *
 *  2. COLLEGE ID — uses models=genai (URL-based GET)
 *     → REJECT if ai_generated > 0.35
 *
 * Both models work on Sightengine FREE tier.
 * The liveness model is NOT used — it requires a paid plan.
 *
 * Vercel env vars required:
 *   SIGHTENGINE_API_USER
 *   SIGHTENGINE_API_SECRET
 *   (set to ALL environments, not just Production)
 */

import { IncomingForm } from 'formidable';
import fs from 'fs';
import FormData from 'form-data';

export const config = { api: { bodyParser: false } };

// AI score threshold — anything above this is flagged as AI-generated
// 0.35 = strict (catches most AI images while allowing real photos)
const AI_THRESHOLD = 0.35;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ status: 'error', detail: 'Method not allowed' });

  const API_USER   = process.env.SIGHTENGINE_API_USER   ?? '';
  const API_SECRET = process.env.SIGHTENGINE_API_SECRET ?? '';

  // Log env status for debugging (value is hidden, just presence)
  console.log('[check-selfie] API_USER present:', !!API_USER, '| API_SECRET present:', !!API_SECRET);

  if (!API_USER || !API_SECRET) {
    // Keys missing — HARD FAIL, do not silently approve
    return res.status(200).json({
      status: 'failed',
      selfieStatus: 'failed',
      idStatus: 'skipped',
      detail: 'AI verification is not configured. Contact the administrator to set up Sightengine API keys.',
    });
  }

  try {
    const { fields, files } = await parseForm(req);
    const mediaFile = files.media?.[0] ?? files.media;
    const idUrl     = fields.idUrl?.[0]  ?? fields.idUrl  ?? null;

    console.log('[check-selfie] mediaFile:', !!mediaFile, '| idUrl:', idUrl?.slice(0, 60));

    if (!mediaFile) {
      return res.status(200).json({ status: 'failed', detail: 'No selfie image received.' });
    }

    // ── CHECK 1: Selfie — genai + face ────────────────────────────────────────
    const selfieResult = await checkSelfie(mediaFile, API_USER, API_SECRET);
    console.log('[check-selfie] selfieResult:', JSON.stringify(selfieResult));

    // Always clean up temp file
    try { fs.unlinkSync(mediaFile.filepath ?? mediaFile.path); } catch {}

    // Hard-fail cases: reject immediately
    if (selfieResult.status === 'failed') {
      return res.status(200).json({
        status: 'failed',
        selfieStatus: 'failed',
        idStatus: 'skipped',
        ...selfieResult,
      });
    }

    // ── CHECK 2: College ID — genai model ─────────────────────────────────────
    let idResult = { status: 'skipped', isAIGenerated: false, aiScore: 0, detail: 'No ID photo URL provided.' };
    if (idUrl) {
      idResult = await checkIdGenAI(idUrl, API_USER, API_SECRET);
      console.log('[check-selfie] idResult:', JSON.stringify(idResult));
    }

    // ── Combine ───────────────────────────────────────────────────────────────
    let finalStatus = selfieResult.status;
    let finalDetail = selfieResult.detail;

    if (idResult.status === 'failed') {
      finalStatus = 'failed';
      finalDetail = idResult.detail;
    } else if (idResult.status === 'suspicious') {
      // ID is AI-generated
      finalStatus = 'failed';
      finalDetail = idResult.detail;
    } else if (selfieResult.status === 'suspicious') {
      finalStatus = 'suspicious';
      finalDetail = selfieResult.detail;
    } else {
      // Both passed (or ID skipped)
      finalStatus = 'passed';
      finalDetail = idUrl
        ? `Selfie is real (AI score: ${selfieResult.aiScorePct}%). College ID appears genuine (AI score: ${idResult.aiScorePct ?? 0}%).`
        : `Selfie is real (AI score: ${selfieResult.aiScorePct}%).`;
    }

    return res.status(200).json({
      status:          finalStatus,
      selfieStatus:    selfieResult.status,
      idStatus:        idResult.status,
      faceDetected:    selfieResult.faceDetected,
      isRealFace:      selfieResult.isRealFace,
      isAIGenerated:   selfieResult.isAIGenerated || idResult.isAIGenerated,
      aiScore:         selfieResult.aiScore,
      faceConfidence:  selfieResult.faceConfidence,
      detail:          finalDetail,
      idDetail:        idResult.detail,
      _debug: {
        selfieAiScore: selfieResult.aiScore,
        idAiScore:     idResult.aiScore ?? null,
        threshold:     AI_THRESHOLD,
      },
    });

  } catch (err) {
    console.error('[check-selfie] Unexpected error:', err.message, err.stack);
    // Don't silently approve on error — return failed so it goes to admin queue
    return res.status(200).json({
      status: 'suspicious',
      detail: 'AI check encountered an error. Your documents will be reviewed manually.',
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  CHECK SELFIE: genai + face models together in one API call
// ─────────────────────────────────────────────────────────────────────────────
async function checkSelfie(mediaFile, apiUser, apiSecret) {
  try {
    const form = new FormData();
    form.append(
      'media',
      fs.createReadStream(mediaFile.filepath ?? mediaFile.path),
      { filename: mediaFile.originalFilename ?? 'selfie.jpg', contentType: mediaFile.mimetype ?? 'image/jpeg' }
    );
    form.append('models',     'genai,face');   // both on free tier
    form.append('api_user',   apiUser);
    form.append('api_secret', apiSecret);

    const response = await fetch('https://api.sightengine.com/1.0/check.json', {
      method: 'POST',
      headers: form.getHeaders(),
      body: form,
    });

    const raw = await response.text();
    console.log('[selfie-raw]', raw.slice(0, 500));

    if (!response.ok) {
      return { status: 'suspicious', faceDetected: null, isRealFace: null, isAIGenerated: null, aiScore: null, aiScorePct: null, faceConfidence: null, detail: `Sightengine HTTP ${response.status} — will be reviewed manually.` };
    }

    let data;
    try { data = JSON.parse(raw); } catch {
      return { status: 'suspicious', faceDetected: null, isRealFace: null, isAIGenerated: null, aiScore: null, aiScorePct: null, faceConfidence: null, detail: 'AI check parse error — will be reviewed manually.' };
    }

    if (data.status !== 'success') {
      const msg = data.error?.message ?? 'Unknown API error';
      console.error('[selfie] API error:', msg);
      // Treat API errors as suspicious (manual review) not passed
      return { status: 'suspicious', faceDetected: null, isRealFace: null, isAIGenerated: null, aiScore: null, aiScorePct: null, faceConfidence: null, detail: `AI service error: ${msg}. Will be reviewed manually.` };
    }

    // ── Parse genai score ─────────────────────────────────────────────────────
    // Response: { type: { ai_generated: 0.98, ... }, ... }
    const aiScore    = data.type?.ai_generated ?? 0;
    const aiScorePct = Math.round(aiScore * 100);

    // ── Parse face info ───────────────────────────────────────────────────────
    // Response: { faces: [ { ... } ], ... }
    const faces         = data.faces ?? [];
    const faceDetected  = faces.length > 0;
    const faceConfidence = faceDetected ? (faces[0].attributes?.quality ?? null) : null;

    console.log(`[selfie] aiScore=${aiScore} faces=${faces.length}`);

    // ── Decision logic ────────────────────────────────────────────────────────

    // No face in photo at all
    if (!faceDetected) {
      return {
        status: 'failed', faceDetected: false, isRealFace: false,
        isAIGenerated: aiScore > AI_THRESHOLD, aiScore, aiScorePct, faceConfidence: null,
        detail: 'No human face detected in your selfie. Take a clear photo of your face.',
      };
    }

    // Too many faces
    if (faces.length > 1) {
      return {
        status: 'failed', faceDetected: true, isRealFace: false,
        isAIGenerated: aiScore > AI_THRESHOLD, aiScore, aiScorePct, faceConfidence,
        detail: 'Multiple faces detected. Only your face should be visible in the selfie.',
      };
    }

    // AI-generated face (MidJourney, DALL-E, Stable Diffusion, StyleGAN, etc.)
    if (aiScore > AI_THRESHOLD) {
      return {
        status: 'suspicious', faceDetected: true, isRealFace: false,
        isAIGenerated: true, aiScore, aiScorePct, faceConfidence,
        detail: `AI-generated face detected (${aiScorePct}% AI probability). Your selfie must be a real live photo — not AI-generated.`,
      };
    }

    // Passed
    return {
      status: 'passed', faceDetected: true, isRealFace: true,
      isAIGenerated: false, aiScore, aiScorePct, faceConfidence,
      detail: `Real photo confirmed (${aiScorePct}% AI probability — below ${Math.round(AI_THRESHOLD * 100)}% threshold).`,
    };

  } catch (err) {
    console.error('[selfie] Exception:', err.message);
    return { status: 'suspicious', faceDetected: null, isRealFace: null, isAIGenerated: null, aiScore: null, aiScorePct: null, faceConfidence: null, detail: 'Selfie check failed — will be reviewed manually.' };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  CHECK COLLEGE ID: genai model via URL
// ─────────────────────────────────────────────────────────────────────────────
async function checkIdGenAI(idUrl, apiUser, apiSecret) {
  try {
    const params = new URLSearchParams({
      url:        idUrl,
      models:     'genai',
      api_user:   apiUser,
      api_secret: apiSecret,
    });

    const response = await fetch(`https://api.sightengine.com/1.0/check.json?${params}`);
    const raw      = await response.text();
    console.log('[id-raw]', raw.slice(0, 400));

    if (!response.ok) {
      return { status: 'skipped', isAIGenerated: false, aiScore: null, aiScorePct: null, detail: 'ID check service unavailable — will proceed.' };
    }

    let data;
    try { data = JSON.parse(raw); } catch {
      return { status: 'skipped', isAIGenerated: false, aiScore: null, aiScorePct: null, detail: 'ID check parse error.' };
    }

    if (data.status !== 'success') {
      return { status: 'skipped', isAIGenerated: false, aiScore: null, aiScorePct: null, detail: data.error?.message ?? 'ID check API error.' };
    }

    const aiScore    = data.type?.ai_generated ?? 0;
    const aiScorePct = Math.round(aiScore * 100);

    console.log(`[id] aiScore=${aiScore}`);

    if (aiScore > AI_THRESHOLD) {
      return {
        status: 'suspicious', isAIGenerated: true, aiScore, aiScorePct,
        detail: `College ID appears AI-generated (${aiScorePct}% AI probability). Upload a real physical ID card.`,
      };
    }

    return {
      status: 'passed', isAIGenerated: false, aiScore, aiScorePct,
      detail: `College ID looks genuine (${aiScorePct}% AI probability).`,
    };

  } catch (err) {
    console.error('[id] Exception:', err.message);
    return { status: 'skipped', isAIGenerated: false, aiScore: null, aiScorePct: null, detail: 'ID check failed: ' + err.message };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Parse multipart/form-data
// ─────────────────────────────────────────────────────────────────────────────
function parseForm(req) {
  return new Promise((resolve, reject) => {
    const form = new IncomingForm({ keepExtensions: true, maxFileSize: 10 * 1024 * 1024 });
    form.parse(req, (err, fields, files) => {
      if (err) reject(err);
      else resolve({ fields, files });
    });
  });
}
