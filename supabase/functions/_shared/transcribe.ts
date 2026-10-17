// Voice notes → text, so people can book by talking (Lebanese Arabic, Arabizi or English).
//
// Secrets: OPENAI_API_KEY, optional OPENAI_TRANSCRIBE_MODEL (default gpt-4o-mini-transcribe, falls back to whisper-1).
// WhatsApp voice notes are OGG/Opus, which the OpenAI transcription API accepts (max 25 MB).
import { downloadMedia } from './whatsapp.ts';

// Helps with Lebanese place names and brand words. Kept in the languages people speak.
const HINT =
  'رسالة صوتية لشركة توصيل سريع (SAREE3) بلبنان، باللهجة اللبنانية أو بالإنجليزي. ' +
  'مناطق: الحمرا، الأشرفية، فردان، بدارو، الجميزة، مار مخايل، برج حمود، سن الفيل، الدكوانة، الحازمية، بعبدا، الضاحية، خلدة، جونية، كسروان، جبيل، صيدا، طرابلس، زحلة. ' +
  'Whish, OMT, cash, delivery, pick-up, moto, captain, كابتن، مشوار، دليفري.';

/** WhatsApp voice note: download it from Meta, then transcribe. */
export async function transcribeVoiceNote(mediaId: string): Promise<{ text?: string; error?: string }> {
  const media = await downloadMedia(mediaId);
  if (!media.bytes) return { error: media.error ?? 'download failed' };
  const mime = (media.mime ?? 'audio/ogg').split(';')[0].trim();
  const ext = ({ 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'm4a', 'audio/amr': 'amr', 'audio/webm': 'webm', 'audio/wav': 'wav' } as Record<string, string>)[mime] ?? 'ogg';
  return transcribeAudio(media.bytes, mime, `voice.${ext}`);
}

/** Any recorded audio (WhatsApp voice note, or the mic in the app) → text. */
export async function transcribeAudio(bytes: ArrayBuffer, mime: string, filename: string): Promise<{ text?: string; error?: string }> {
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) return { error: 'voice is off (no OPENAI_API_KEY)' };
  if (bytes.byteLength > 24 * 1024 * 1024) return { error: 'recording too long' };
  if (bytes.byteLength < 1200) return { error: 'recording is empty (microphone gave no sound)' };

  // The configured model first; if OpenAI doesn't know it, fall back to models that exist.
  const models = [...new Set([Deno.env.get('OPENAI_TRANSCRIBE_MODEL') ?? 'gpt-4o-mini-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'])];
  let lastError = '';
  for (const model of models) {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mime.split(';')[0].trim() || 'audio/m4a' }), filename || 'voice.m4a');
    form.append('model', model);
    form.append('prompt', HINT);
    form.append('response_format', 'json');
    try {
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: form,
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        lastError = `${model}: ${out?.error?.message ?? `HTTP ${res.status}`}`;
        console.error(`transcribe ${lastError}`);
        // Only a missing/unsupported model is worth retrying with the next one.
        if (res.status === 404 || /model/i.test(String(out?.error?.message ?? ''))) continue;
        return { error: lastError };
      }
      const text = String(out?.text ?? '').trim();
      return text ? { text } : { error: 'empty transcript' };
    } catch (e) {
      lastError = String(e);
      console.error(`transcribe ${model}: ${lastError}`);
    }
  }
  return { error: lastError || 'transcription failed' };
}
