/**
 * Vercel Serverless Function: /api/check-selfie
 *
 * Uses Sightengine 'liveness' model for identity verification.
 * Detects: AI-generated faces, deepfakes, spoofs, printed photos, no face.
 *
 * Client sends: multipart/form-data with field 'media' (the image file)
 * Server adds: api credentials + liveness model, forwards to Sightengine
 *
 * Vercel env vars (Secret type):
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
      status: 'skipped', faceDetected: null, isRealFace: null,
      isAIGenerated: null, faceConfidence: null, livenessScore: null,
      detail: 'AI keys not configured on server.',
    });
  }

  try {
    // Parse incoming multipart form
    const { files } = await parseForm(req);
    const mediaFile = files.media?.[0] ?? files.media;

    if (!mediaFile) {
      return res.status(200).json({
        status: 'failed', faceDetected: false, isRealFace: false,
        isAIGenerated: false, faceConfidence: 0, livenessScore: null,
        detail: 'No image file received.',
      });
    }

    // Build form for Sightengine with liveness model
    const form = new FormData();
    const fileStream = fs.createReadStream(mediaFile.filepath ?? mediaFile.path);
    const filename   = mediaFile.originalFilename ?? mediaFile.name ?? 'selfie.jpg';
    form.append('media',      fileStream, filename);
    form.append('models',     'liveness');
    form.append('api_user',   API_USER);
    form.append('api_secret', API_SECRET);

    const response = await fetch('https://api.sightengine.com/1.0/check.json', {
      method:  'POST',
      headers: form.getHeaders(),
      body:    form,
    });

    // Clean up temp file
    try { fs.unlinkSync(mediaFile.filepath ?? mediaFile.path); } catch {}

    const raw = await response.text();
    console.log('[check-selfie] Response:', raw.slice(0, 400));

    if (!response.ok) {
      return res.status(200).json({
        status: 'skipped', faceDetected: null, isRealFace: null,
        isAIGenerated: null, faceConfidence: null, livenessScore: null,
        detail: `Sightengine error ${response.status}.`,
      });
    }

    let data;
    try { data = JSON.parse(raw); }
    catch {
      return res.status(200).json({
        status: 'skipped', faceDetected: null, isRealFace: null,
        isAIGenerated: null, faceConfidence: null, livenessScore: null,
        detail: 'Could not parse AI response.',
      });
    }

    if (data.status !== 'success') {
      return res.status(200).json({
        status: 'skipped', faceDetected: null, isRealFace: null,
        isAIGenerated: null, faceConfidence: null, livenessScore: null,
        detail: data.error?.message ?? 'AI API error.',
      });
    }

    // Parse liveness result
    const liveness        = data.liveness ?? {};
    const livenessScore   = typeof liveness.score === 'number' ? liveness.score : null;
    const rejectionReason = liveness.rejection_reason ?? '';

    const faceDetected  = rejectionReason !== 'no_face';
    const isAIGenerated = rejectionReason === 'ai_generated' || rejectionReason === 'deepfake';
    const isSpoof       = rejectionReason === 'spoof' || rejectionReason === 'recapture';
    const isLive        = livenessScore !== null && livenessScore >= 0.5 && rejectionReason === '';

    let status = 'passed';
    let detail = `Live selfie verified (score: ${livenessScore != null ? Math.round(livenessScore * 100) : '?'}%).`;

    if (!faceDetected || rejectionReason === 'no_face') {
      status = 'failed';
      detail = 'No human face detected. Please take a clear selfie facing the camera in good lighting.';
    } else if (rejectionReason === 'invalid_face') {
      status = 'failed';
      detail = 'Face is unclear or too far away. Move closer and ensure good lighting.';
    } else if (rejectionReason === 'too_many_faces') {
      status = 'failed';
      detail = 'Multiple faces detected. Please take a selfie with only your face visible.';
    } else if (isAIGenerated) {
      status = 'suspicious';
      detail = 'AI-generated or deepfake image detected. Please take a real live selfie with your phone camera.';
    } else if (rejectionReason === 'inanimate_face') {
      status = 'suspicious';
      detail = 'Face appears to belong to artwork or an inanimate object, not a real person.';
    } else if (isSpoof) {
      status = 'suspicious';
      detail = 'Possible spoofing attempt (printed photo or screen). Please take a fresh live selfie.';
    } else if (!isLive && livenessScore !== null) {
      status = 'suspicious';
      detail = `Liveness score low (${Math.round(livenessScore * 100)}%). This may not be a live photo. Admin will review.`;
    }

    return res.status(200).json({
      status,
      faceDetected,
      isRealFace:     isLive,
      isAIGenerated,
      faceConfidence: livenessScore,
      livenessScore,
      rejectionReason,
      detail,
    });

  } catch (err) {
    console.error('[check-selfie] Error:', err.message, err.stack);
    return res.status(200).json({
      status: 'skipped', faceDetected: null, isRealFace: null,
      isAIGenerated: null, faceConfidence: null, livenessScore: null,
      detail: 'AI check could not complete. Verification will proceed manually.',
    });
  }
}

// Parse multipart form using formidable
function parseForm(req) {
  return new Promise((resolve, reject) => {
    const form = new IncomingForm({ keepExtensions: true, maxFileSize: 10 * 1024 * 1024 });
    form.parse(req, (err, fields, files) => {
      if (err) reject(err);
      else resolve({ fields, files });
    });
  });
}
