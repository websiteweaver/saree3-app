// Text → natural speech for the in-app assistant (OpenAI, same key as voice notes).
// The phone's built-in Arabic voice sounds robotic, so the reply is spoken here,
// saved as a short MP3 in the private 'assistant-audio' bucket, and the app plays
// it from a signed link that expires after 10 minutes.
//
// Secrets: OPENAI_API_KEY, optional OPENAI_TTS_MODEL (default gpt-4o-mini-tts),
// optional OPENAI_TTS_VOICE (default coral).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

const BUCKET = 'assistant-audio';

async function synthesize(text: string, lang: 'ar' | 'en' | 'fr', model: string): Promise<{ bytes?: ArrayBuffer; error?: string }> {
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) return { error: 'no OPENAI_API_KEY' };
  const body: Record<string, unknown> = {
    model,
    voice: Deno.env.get('OPENAI_TTS_VOICE') ?? 'coral',
    input: text.slice(0, 1200),
    response_format: 'mp3',
  };
  if (!model.startsWith('tts-')) {
    body.instructions =
      lang === 'ar'
        ? 'Speak naturally and warmly, like a friendly young Lebanese customer-service agent. Clear Levantine Arabic pronunciation, normal speed, calm and upbeat.'
        : lang === 'fr'
          ? 'Speak natural French warmly, like a friendly customer-service agent. Normal speed, calm and upbeat.'
          : 'Speak naturally and warmly, like a friendly customer-service agent. Normal speed, calm and upbeat.';
  }
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) return { error: `tts ${model} ${res.status}: ${(await res.text()).slice(0, 300)}` };
  return { bytes: await res.arrayBuffer() };
}

/** Returns a short-lived link to the spoken reply, or null if speech isn't available. */
export async function speakToUrl(admin: SupabaseClient, userId: string, text: string, lang: 'ar' | 'en' | 'fr'): Promise<string | null> {
  const preferred = Deno.env.get('OPENAI_TTS_MODEL') ?? 'gpt-4o-mini-tts';
  let out = await synthesize(text, lang, preferred);
  if (!out.bytes && preferred !== 'tts-1') {
    console.error(`assistant tts: ${out.error} — retrying with tts-1`);
    out = await synthesize(text, lang, 'tts-1');
  }
  if (!out.bytes) {
    console.error(`assistant tts: ${out.error}`);
    return null;
  }

  // Keep only this customer's latest reply.
  const { data: old } = await admin.storage.from(BUCKET).list(userId, { limit: 100 });
  if (old?.length) await admin.storage.from(BUCKET).remove(old.map((f) => `${userId}/${f.name}`));

  const path = `${userId}/${Date.now()}.mp3`;
  const { error } = await admin.storage.from(BUCKET).upload(path, out.bytes, { contentType: 'audio/mpeg', upsert: false });
  if (error) {
    console.error(`assistant tts upload: ${error.message}`);
    return null;
  }
  const { data } = await admin.storage.from(BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}
