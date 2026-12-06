// Links in WhatsApp messages (a menu on a website, a PDF, a Google Drive file, a photo link):
// open them so the AI and the daily-menu reader can see what's inside.

const MAX_BYTES = 15 * 1024 * 1024;

/** First http(s) link in a message, or null. */
export function firstUrl(text: string): string | null {
  const m = (text ?? '').match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,!?؟،]+$/, '') : null;
}

/** Share links that hide the real file behind a viewer page. */
function directUrl(url: string): string {
  const drive = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:.*&)?id=)([\w-]{10,})/);
  if (drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  if (/dropbox\.com\//.test(url)) return url.replace(/([?&])dl=0/, '$1dl=1');
  return url;
}

function htmlToText(html: string): string {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const desc = html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*content=["']([^"']*)/i)?.[1] ?? '';
  const body = html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return [title, desc, body].join('\n')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t\r\f\v]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

/**
 * Opens a link. A PDF or image comes back as bytes (for Gemini/Claude to read); a web page as its text.
 * Never throws.
 */
export async function readLink(url: string): Promise<{ bytes?: Uint8Array; mime?: string; text?: string; error?: string }> {
  try {
    const res = await fetch(directUrl(url), {
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; SAREE3-bot)', accept: 'text/html,application/pdf,image/*;q=0.9,*/*;q=0.5' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_BYTES) return { error: 'file too big' };
    let mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_BYTES) return { error: 'file too big' };
    // Some servers send PDFs as octet-stream.
    if (!/^(image\/|application\/pdf)/.test(mime) && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) mime = 'application/pdf';
    if (/^image\/(jpeg|png|webp|gif)$/.test(mime) || mime === 'application/pdf') return { bytes: buf, mime };
    if (/html|text\/plain|xml|json/.test(mime) || !mime) {
      const text = htmlToText(new TextDecoder().decode(buf)).slice(0, 8000);
      return text.length > 20 ? { text } : { error: 'empty page' };
    }
    return { error: `can't read ${mime}` };
  } catch (e) {
    return { error: String(e).slice(0, 150) };
  }
}
