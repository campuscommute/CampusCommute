// Supabase Edge Function: check-selfie
// Calls Sightengine API server-side — API keys never reach the browser
// Deploy: supabase functions deploy check-selfie
//
// Set secrets (run once in terminal):
//   supabase secrets set SIGHTENGINE_API_USER=1930360367
//   supabase secrets set SIGHTENGINE_API_SECRET=sqBmC9Yxwb9UN9QBYRkJFvotezhR3eYa

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const API_USER   = Deno.env.get('SIGHTENGINE_API_USER')   ?? '';
    const API_SECRET = Deno.env.get('SIGHTENGINE_API_SECRET') ?? '';

    if (!API_USER || !API_SECRET) {
      return new Response(
        JSON.stringify({ status: 'skipped', detail: 'AI check not configured on server.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Expect multipart/form-data with field "image" (the file)
    const body = await req.formData();
    const imageFile = body.get('image') as File | null;

    if (!imageFile) {
      return new Response(
        JSON.stringify({ status: 'failed', detail: 'No image file provided.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Forward to Sightengine
    const form = new FormData();
    form.append('media',      imageFile, imageFile.name);
    form.append('models',     'properties,genai');
    form.append('api_user',   API_USER);
    form.append('api_secret', API_SECRET);

    const res = await fetch('https://api.sightengine.com/1.0/check.json', {
      method: 'POST',
      body:   form,
    });

    const raw = await res.text();

    if (!res.ok) {
      return new Response(
        JSON.stringify({ status: 'skipped', detail: `Sightengine error ${res.status}: ${raw}` }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let data: any;
    try { data = JSON.parse(raw); }
    catch {
      return new Response(
        JSON.stringify({ status: 'skipped', detail: 'Unreadable response from AI service.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (data.status !== 'success') {
      return new Response(
        JSON.stringify({ status: 'skipped', detail: data.error?.message ?? 'AI API error.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Parse results
    const faces           = data.faces ?? [];
    const faceDetected    = faces.length > 0;
    const faceRealScore   = faceDetected ? (faces[0]?.type?.real ?? 0) : 0;
    const isRealFace      = faceDetected && faceRealScore >= 0.5;
    const aiScore         = data.type?.ai_generated ?? 0;
    const isAIGenerated   = aiScore > 0.5;

    let status = 'passed';
    let detail = `Real face verified (${Math.round(faceRealScore * 100)}% confidence).`;

    if (!faceDetected) {
      status = 'failed';
      detail = 'No face detected. Please upload a clear photo of your face.';
    } else if (isAIGenerated) {
      status = 'suspicious';
      detail = `Image appears AI-generated (${Math.round(aiScore * 100)}% confidence). Upload a real selfie.`;
    } else if (!isRealFace) {
      status = 'suspicious';
      detail = `Face does not appear genuine (real score: ${Math.round(faceRealScore * 100)}%).`;
    }

    return new Response(
      JSON.stringify({ status, faceDetected, isRealFace, isAIGenerated, faceConfidence: faceRealScore, detail }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (err) {
    return new Response(
      JSON.stringify({ status: 'skipped', detail: `Server error: ${err.message}` }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
