/**
 * Vercel Serverless Function: /api/check-selfie
 * 
 * Does two checks:
 * 1. Selfie quality: real face, not AI-generated
 * 2. Face match: selfie vs college ID photo
 *
 * Vercel env vars (Secret type):
 *   SIGHTENGINE_API_USER   = 1930360367
 *   SIGHTENGINE_API_SECRET = sqBmC9Yxwb9UN9QBYRkJFvotezhR3eYa
 */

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
      detail: 'AI check not configured. Add SIGHTENGINE_API_USER and SIGHTENGINE_API_SECRET to Vercel environment variables.',
    });
  }

  try {
    // Read raw multipart body
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody    = Buffer.concat(chunks);
    const contentType = req.headers['content-type'] ?? '';

    // ── Step 1: Check selfie quality (real face, not AI-generated) ───────────
    const selfieCheck = await checkImage(rawBody, contentType, API_USER, API_SECRET);
    if (selfieCheck.status === 'failed') {
      return res.status(200).json(selfieCheck);
    }

    // ── Step 2: Face comparison — selfie vs ID (if ID URL provided) ──────────
    // The client sends idImageUrl as a query param if available
    const idImageUrl = new URL(req.url, 'http://localhost').searchParams.get('idUrl');
    let faceMatchScore = null;
    let faceMatchPassed = null;

    if (idImageUrl && selfieCheck.faceDetected) {
      try {
        const matchResult = await compareFaces(rawBody, contentType, idImageUrl, API_USER, API_SECRET);
        faceMatchScore  = matchResult.score;
        faceMatchPassed = matchResult.score >= 0.6; // 60% similarity threshold

        if (!faceMatchPassed) {
          return res.status(200).json({
            ...selfieCheck,
            status: 'suspicious',
            faceMatchScore,
            faceMatchPassed: false,
            detail: `Selfie and college ID face do not match (similarity: ${Math.round(matchResult.score * 100)}%). Please ensure your selfie matches your college ID photo.`,
          });
        }
      } catch (matchErr) {
        console.warn('[check-selfie] Face match failed:', matchErr.message);
        // Don't block if match check fails — just note it
        faceMatchScore  = null;
        faceMatchPassed = null;
      }
    }

    return res.status(200).json({
      ...selfieCheck,
      faceMatchScore,
      faceMatchPassed,
      detail: faceMatchPassed
        ? `${selfieCheck.detail} Face matches college ID (${Math.round((faceMatchScore ?? 0) * 100)}% similarity).`
        : selfieCheck.detail,
    });

  } catch (err) {
    console.error('[check-selfie] Error:', err);
    return res.status(200).json({
      status: 'skipped',
      detail: 'AI check could not complete. Verification will proceed manually.',
    });
  }
}

// ─── Check single image quality ───────────────────────────────────────────────
async function checkImage(rawBody, contentType, apiUser, apiSecret) {
  const response = await fetch('https://api.sightengine.com/1.0/check.json', {
    method: 'POST',
    headers: { 'Content-Type': contentType, 'Content-Length': String(rawBody.length) },
    body: rawBody,
  });

  const raw = await response.text();
  if (!response.ok) {
    return { status: 'skipped', detail: `AI service error ${response.status}.` };
  }

  let data;
  try { data = JSON.parse(raw); } catch {
    return { status: 'skipped', detail: 'Unreadable AI response.' };
  }

  if (data.status !== 'success') {
    return { status: 'skipped', detail: data.error?.message ?? 'AI API error.' };
  }

  const faces         = data.faces ?? [];
  const faceDetected  = faces.length > 0;
  const faceRealScore = faceDetected ? (faces[0]?.type?.real ?? 0) : 0;
  const isRealFace    = faceDetected && faceRealScore >= 0.5;
  const aiScore       = data.type?.ai_generated ?? 0;
  const isAIGenerated = aiScore > 0.5;

  if (!faceDetected) {
    return { status: 'failed', faceDetected: false, isRealFace: false, isAIGenerated: false, faceConfidence: 0,
      detail: 'No face detected. Please upload a clear photo of your face looking at the camera.' };
  }
  if (isAIGenerated) {
    return { status: 'suspicious', faceDetected: true, isRealFace, isAIGenerated: true, faceConfidence: faceRealScore,
      detail: `Image appears AI-generated (${Math.round(aiScore * 100)}% confidence). Upload a real selfie.` };
  }
  if (!isRealFace) {
    return { status: 'suspicious', faceDetected: true, isRealFace: false, isAIGenerated: false, faceConfidence: faceRealScore,
      detail: `Face does not appear genuine (confidence: ${Math.round(faceRealScore * 100)}%). Take a fresh selfie.` };
  }

  return { status: 'passed', faceDetected: true, isRealFace: true, isAIGenerated: false, faceConfidence: faceRealScore,
    detail: `Real face verified (${Math.round(faceRealScore * 100)}% confidence).` };
}

// ─── Compare two faces ────────────────────────────────────────────────────────
async function compareFaces(selfieBuffer, contentType, idImageUrl, apiUser, apiSecret) {
  // Sightengine face-match requires two URLs or one file + one URL
  // We use the compare endpoint with selfie as file and ID as url
  const form = new FormData();
  const blob = new Blob([selfieBuffer]);
  form.append('media',      blob, 'selfie.jpg');
  form.append('url2',       idImageUrl);
  form.append('models',     'face-similarity');
  form.append('api_user',   apiUser);
  form.append('api_secret', apiSecret);

  const response = await fetch('https://api.sightengine.com/1.0/check.json', {
    method: 'POST',
    body: form,
  });

  const raw = await response.text();
  const data = JSON.parse(raw);

  if (data.status !== 'success') {
    throw new Error(data.error?.message ?? 'Face match API error');
  }

  // similarity is 0-1
  const score = data.similarity ?? data.faces?.[0]?.similarity ?? 0;
  return { score };
}
