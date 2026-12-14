/**
 * Vercel Serverless Function: /api/check-selfie
 * Proxies image to Sightengine — API keys stay server-side, never in browser.
 *
 * Add to Vercel → Settings → Environment Variables:
 *   SIGHTENGINE_API_USER   = 1930360367          (Type: Secret)
 *   SIGHTENGINE_API_SECRET = sqBmC9Yxwb9UN9QBYRkJFvotezhR3eYa  (Type: Secret)
 *
 * Note: NO VITE_ prefix — these are server-only, not exposed to the browser.
 */

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  // CORS — allow requests from your own domain
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'error', detail: 'Method not allowed' });
  }

  const API_USER   = process.env.SIGHTENGINE_API_USER   ?? '';
  const API_SECRET = process.env.SIGHTENGINE_API_SECRET ?? '';

  if (!API_USER || !API_SECRET) {
    return res.status(200).json({
      status: 'skipped',
      detail: 'AI check not configured. Set SIGHTENGINE_API_USER and SIGHTENGINE_API_SECRET in Vercel environment variables.',
    });
  }

  try {
    // Read raw body as buffer
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks);

    // Extract Content-Type to pass multipart boundary to Sightengine
    const contentType = req.headers['content-type'] ?? '';

    // Forward multipart form to Sightengine
    const response = await fetch('https://api.sightengine.com/1.0/check.json', {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(rawBody.length),
      },
      body: rawBody,
    });

    const raw = await response.text();

    if (!response.ok) {
      console.error('[check-selfie] Sightengine error:', response.status, raw);
      return res.status(200).json({
        status: 'skipped',
        detail: `AI service returned ${response.status}. Verification will proceed manually.`,
      });
    }

    let data;
    try { data = JSON.parse(raw); }
    catch {
      return res.status(200).json({ status: 'skipped', detail: 'Unreadable response from AI service.' });
    }

    if (data.status !== 'success') {
      return res.status(200).json({
        status: 'skipped',
        detail: data.error?.message ?? 'AI API returned an error.',
      });
    }

    // Parse results
    const faces         = data.faces ?? [];
    const faceDetected  = faces.length > 0;
    const faceRealScore = faceDetected ? (faces[0]?.type?.real ?? 0) : 0;
    const isRealFace    = faceDetected && faceRealScore >= 0.5;
    const aiScore       = data.type?.ai_generated ?? 0;
    const isAIGenerated = aiScore > 0.5;

    let status = 'passed';
    let detail = `Real face verified (${Math.round(faceRealScore * 100)}% confidence).`;

    if (!faceDetected) {
      status = 'failed';
      detail = 'No face detected. Please upload a clear, well-lit photo of your face.';
    } else if (isAIGenerated) {
      status = 'suspicious';
      detail = `Image appears AI-generated (${Math.round(aiScore * 100)}% confidence). Upload a real selfie.`;
    } else if (!isRealFace) {
      status = 'suspicious';
      detail = `Face does not appear genuine (confidence: ${Math.round(faceRealScore * 100)}%). Please take a fresh selfie.`;
    }

    return res.status(200).json({
      status,
      faceDetected,
      isRealFace,
      isAIGenerated,
      faceConfidence: faceRealScore,
      detail,
    });

  } catch (err) {
    console.error('[check-selfie] Error:', err);
    return res.status(200).json({
      status: 'skipped',
      detail: 'AI check could not complete due to a server error. Verification will proceed manually.',
    });
  }
}
