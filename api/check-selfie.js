/**
 * Vercel Serverless Function: /api/check-selfie
 *
 * Checks selfie + college ID for AI-generation using Sightengine `genai` model.
 * Works on FREE Sightengine tier.
 *
 * Required Vercel env vars (All Environments):
 *   SIGHTENGINE_API_USER
 *   SIGHTENGINE_API_SECRET
 */

import { IncomingForm } from 'formidable';
import fs from 'fs';
import FormData from 'form-data';

export const config = { api: { bodyParser: false } };

// Reject anything above 40% AI probability
const AI_THRESHOLD = 0.40;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ status: 'error', detail: 'Method not allowed' });

  const API_USER   = process.env.SIGHTENGINE_API_USER   ?? '';
  const API_SECRET = process.env.SIGHTENGINE_API_SECRET ?? '';

  console.log('[check-selfie] user:', API_USER ? API_USER.slice(0,4)+'***' : 'MISSING', '| secret:', !!API_SECRET);

  if (!API_USER || !API_SECRET) {
    return res.status(200).json({
      status: 'failed',
      detail: 'AI verification keys not configured. Please contact the administrator.',
    });
  }

  try {
    const { fields, files } = await parseForm(req);
    const mediaFile = files.media?.[0] ?? files.media;
    const idUrl     = fields.idUrl?.[0] ?? fields.idUrl ?? null;

    console.log('[check-selfie] file received:', !!mediaFile, '| idUrl:', !!idUrl);

    if (!mediaFile) {
      return res.status(200).json({ status: 'failed', detail: 'No selfie image received. Please try again.' });
    }

    // ── CHECK 1: Selfie — genai only (free tier, no face model needed) ─────────
    const selfieResult = await checkSelfie(mediaFile, API_USER, API_SECRET);
    console.log('[selfie result]', JSON.stringify(selfieResult));

    try { fs.unlinkSync(mediaFile.filepath ?? mediaFile.path); } catch {}

    if (selfieResult.status === 'failed') {
      return res.status(200).json({ ...selfieResult, selfieStatus: 'failed', idStatus: 'skipped' });
    }

    // ── CHECK 2: College ID — genai via URL ───────────────────────────────────
    let idResult = { status: 'skipped', isAIGenerated: false, aiScore: 0, aiScorePct: 0, detail: 'No ID URL provided.' };
    if (idUrl) {
      idResult = await checkIdGenAI(idUrl, API_USER, API_SECRET);
      console.log('[id result]', JSON.stringify(idResult));
    }

    // ── Combine ───────────────────────────────────────────────────────────────
    let finalStatus = selfieResult.status;
    let finalDetail = selfieResult.detail;

    if (idResult.status === 'suspicious') {
      finalStatus = 'failed';
      finalDetail = idResult.detail;
    } else if (selfieResult.status === 'suspicious') {
      finalStatus = 'suspicious';
      finalDetail = selfieResult.detail;
    } else {
      finalStatus = 'passed';
      finalDetail = idUrl && idResult.status === 'passed'
        ? `Selfie looks real (${selfieResult.aiScorePct}% AI score). College ID looks genuine (${idResult.aiScorePct}% AI score).`
        : `Selfie looks real (${selfieResult.aiScorePct}% AI score).`;
    }

    return res.status(200).json({
      status:        finalStatus,
      selfieStatus:  selfieResult.status,
      idStatus:      idResult.status,
      isAIGenerated: selfieResult.isAIGenerated || idResult.isAIGenerated,
      aiScore:       selfieResult.aiScore,
      detail:        finalDetail,
      idDetail:      idResult.detail,
    });

  } catch (err) {
    console.error('[check-selfie] error:', err.message);
    return res.status(200).json({
      status: 'suspicious',
      detail: 'AI check failed — your documents will be reviewed manually by an admin.',
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  SELFIE: upload file, use genai model only
// ─────────────────────────────────────────────────────────────────────────────
async function checkSelfie(mediaFile, apiUser, apiSecret) {
  try {
    const filePath = mediaFile.filepath ?? mediaFile.path;
    const fileName = mediaFile.originalFilename ?? mediaFile.newFilename ?? 'selfie.jpg';
    const mimeType = mediaFile.mimetype ?? 'image/jpeg';

    const form = new FormData();
    form.append('media', fs.createReadStream(filePath), { filename: fileName, contentType: mimeType });
    form.append('models',     'genai');
    form.append('api_user',   apiUser);
    form.append('api_secret', apiSecret);

    const response = await fetch('https://api.sightengine.com/1.0/check.json', {
      method:  'POST',
      headers: form.getHeaders(),
      body:    form,
    });

    const raw = await response.text();
    console.log('[selfie-raw]', raw.slice(0, 400));

    if (!response.ok) {
      // HTTP error from Sightengine — log it and treat as suspicious (manual review)
      console.error('[selfie] HTTP', response.status, raw.slice(0, 200));
      return { status: 'suspicious', isAIGenerated: null, aiScore: null, aiScorePct: null, detail: `AI check unavailable (HTTP ${response.status}) — will be reviewed manually.` };
    }

    let data;
    try { data = JSON.parse(raw); } catch {
      return { status: 'suspicious', isAIGenerated: null, aiScore: null, aiScorePct: null, detail: 'AI check parse error — will be reviewed manually.' };
    }

    if (data.status !== 'success') {
      const msg = data.error?.message ?? JSON.stringify(data.error ?? 'API error');
      console.error('[selfie] API error:', msg);
      return { status: 'suspicious', isAIGenerated: null, aiScore: null, aiScorePct: null, detail: `AI service: ${msg} — will be reviewed manually.` };
    }

    // genai response: { type: { ai_generated: 0.02 }, ... }
    const aiScore    = data.type?.ai_generated ?? 0;
    const aiScorePct = Math.round(aiScore * 100);

    console.log(`[selfie] aiScore=${aiScore} (threshold=${AI_THRESHOLD})`);

    if (aiScore > AI_THRESHOLD) {
      return {
        status: 'suspicious', isAIGenerated: true, aiScore, aiScorePct,
        detail: `Selfie appears AI-generated (${aiScorePct}% probability). Please upload a real live photo of yourself.`,
      };
    }

    return {
      status: 'passed', isAIGenerated: false, aiScore, aiScorePct,
      detail: `Selfie looks real (${aiScorePct}% AI probability — below ${Math.round(AI_THRESHOLD * 100)}% threshold).`,
    };

  } catch (err) {
    console.error('[selfie] exception:', err.message);
    return { status: 'suspicious', isAIGenerated: null, aiScore: null, aiScorePct: null, detail: 'Selfie check failed — will be reviewed manually.' };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  COLLEGE ID: URL-based genai check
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
    console.log('[id-raw]', raw.slice(0, 300));

    if (!response.ok) {
      return { status: 'skipped', isAIGenerated: false, aiScore: 0, aiScorePct: 0, detail: 'ID check unavailable — skipped.' };
    }

    let data;
    try { data = JSON.parse(raw); } catch {
      return { status: 'skipped', isAIGenerated: false, aiScore: 0, aiScorePct: 0, detail: 'ID check parse error.' };
    }

    if (data.status !== 'success') {
      return { status: 'skipped', isAIGenerated: false, aiScore: 0, aiScorePct: 0, detail: data.error?.message ?? 'ID check error.' };
    }

    const aiScore    = data.type?.ai_generated ?? 0;
    const aiScorePct = Math.round(aiScore * 100);

    console.log(`[id] aiScore=${aiScore}`);

    if (aiScore > AI_THRESHOLD) {
      return {
        status: 'suspicious', isAIGenerated: true, aiScore, aiScorePct,
        detail: `College ID appears AI-generated (${aiScorePct}% probability). Upload your real physical ID card.`,
      };
    }

    return {
      status: 'passed', isAIGenerated: false, aiScore, aiScorePct,
      detail: `College ID looks genuine (${aiScorePct}% AI probability).`,
    };

  } catch (err) {
    return { status: 'skipped', isAIGenerated: false, aiScore: 0, aiScorePct: 0, detail: 'ID check failed: ' + err.message };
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
