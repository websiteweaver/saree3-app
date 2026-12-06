import { geminiGenerate } from './gemini.ts';
// Photos and videos customers send on WhatsApp → a short written description for the agent.
//
// People send a screenshot of what they want, a photo of a shop sign, a receipt, an order list,
// a map screenshot or a picture of the parcel. Gemini looks at it and writes down what matters
// for booking a delivery, so the agent can answer instead of "I can't see images".
// Secrets: GEMINI_API_KEY (photos and videos); without it, ANTHROPIC_API_KEY reads photos (not videos).
import { downloadMedia } from './whatsapp.ts';

const PROMPT = `A customer sent this to SAREE3, a delivery / errand / moto-ride service in Lebanon, on WhatsApp.
Describe it for the dispatcher in at most 6 short lines, in English:
- What it shows (the item, a shop, a menu, a receipt, a screenshot of an app, a map, a person, a document...).
- Copy any text that matters exactly as written (Arabic stays Arabic): addresses, area or building names, shop or restaurant names, item names and quantities, prices, phone numbers, order numbers.
- If it is a map or a location screenshot, say which place / area it points to if you can read it.
Do not guess what you cannot see. No greetings, no advice.`;

const MAX_INLINE = 18 * 1024 * 1024;

export async function describeMedia(mediaId: string): Promise<{ text?: string; error?: string }> {
  const key = Deno.env.get('GEMINI_API_KEY');
  const claude = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key && !claude) return { error: 'no GEMINI_API_KEY or ANTHROPIC_API_KEY' };
  const media = await downloadMedia(mediaId);
  if (!media.bytes) return { error: media.error ?? 'download failed' };
  return describeBytes(new Uint8Array(media.bytes), media.mime ?? 'image/jpeg');
}

/** Same, for a file we already have (e.g. a PDF or photo behind a link). */
export async function describeBytes(u8: Uint8Array, rawMime: string): Promise<{ text?: string; error?: string }> {
  const key = Deno.env.get('GEMINI_API_KEY');
  const claude = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key && !claude) return { error: 'no GEMINI_API_KEY or ANTHROPIC_API_KEY' };
  if (u8.byteLength > MAX_INLINE) return { error: 'file too big to look at' };
  const mime = rawMime.split(';')[0].trim();
  if (!/^(image|video)\//.test(mime) && mime !== 'application/pdf') return { error: `can't look at ${mime}` };

  let bin = '';
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  let geminiError = 'no GEMINI_API_KEY';
  if (key) {
    const r = await askGemini(key, mime, b64);
    if (r.text) return r;
    geminiError = r.error ?? 'failed';
  }
  if (claude && /^image\/(jpeg|png|gif|webp)$/.test(mime)) {
    const r = await askClaude(claude, mime, b64);
    if (r.text) return r;
    return { error: `gemini: ${geminiError} | claude: ${r.error}` };
  }
  return { error: `gemini: ${geminiError}` };
}

async function askClaude(key: string, mime: string, b64: string): Promise<{ text?: string; error?: string }> {
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-haiku-4-5-20251001',
        max_tokens: 600,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }, { type: 'text', text: PROMPT }] }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return { error: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
    const out = await res.json();
    const text = (out?.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
    return text ? { text: text.slice(0, 1500) } : { error: 'empty description' };
  } catch (e) {
    return { error: String(e) };
  }
}

async function askGemini(_key: string, mime: string, b64: string): Promise<{ text?: string; error?: string }> {
  const r = await geminiGenerate({
    model: Deno.env.get('GEMINI_TRANSCRIBE_MODEL'),
    parts: [{ inlineData: { mimeType: mime, data: b64 } }, { text: PROMPT }],
    maxOutputTokens: 1024,
    timeoutMs: 40_000,
  });
  return r.text ? { text: r.text.slice(0, 1500) } : { error: r.error ?? 'empty description' };
}
