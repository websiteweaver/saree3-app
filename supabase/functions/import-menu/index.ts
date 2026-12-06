// import-menu — a restaurant sends photos / a PDF of its menu, we read it and return the dishes.
// Nothing is saved here: the app shows a preview, the restaurant fixes it, then taps "Publish".
// Called from the restaurant app with the signed-in user's token.
// Secrets: GEMINI_API_KEY (same as the other functions).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { publicKey } from '../_shared/keys.ts';
import { geminiGenerate } from '../_shared/gemini.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const MAX_FILES = 8;
const MAX_TOTAL_B64 = 22 * 1024 * 1024;

const PROMPT = `This is the menu of a restaurant in Lebanon (photos or pages, Arabic and/or English).
List EVERY dish and drink on it, in the order they appear. Return JSON only:
{"items":[{"category":"","category_en":"","name":"","name_en":"","description":"","description_en":"","price":0,"currency":"USD"}]}
Rules:
- "category" is the section title as written on the menu (e.g. مقبلات, Sandwiches). Give "category_en" in English too. If the menu has no sections, group sensibly (Starters, Mains, Sandwiches, Desserts, Drinks...).
- "name" is the dish as written. When the menu prints BOTH Arabic and English for a dish (or section), put the Arabic in "name"/"category" and the English in "name_en"/"category_en" (never both languages in one field). If only one language is printed, "name" is that text and "name_en" is a short English version (same as name if already English). Same for categories.
- "description": ingredients/size if the menu prints them, otherwise "". "description_en" its English version or "".
- "price" is a plain number (no symbols or thousands separators). "currency" is "USD" if the price is in dollars ($, 5.5, 12) or "LBP" if in Lebanese pounds (L.L, ل.ل, or numbers like 350,000). If an item has several sizes, make one item per size and put the size in the name. If no price is printed, use null.
- Do not invent dishes. Skip phone numbers, addresses, slogans and service charges.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(), {
    auth: { persistSession: false },
    global: { headers: { Authorization: auth } },
  });
  const { data: who } = await userClient.auth.getUser();
  if (!who?.user) return reply({ error: 'unauthorized' }, 401);

  // Only people who run a restaurant (or admins) may use it: it costs money.
  const { data: places } = await userClient.rpc('my_restaurants');
  const { data: prof } = await userClient.from('profiles').select('role').eq('id', who.user.id).maybeSingle();
  if (!(Array.isArray(places) && places.length) && prof?.role !== 'admin') return reply({ error: 'not_a_restaurant' }, 403);

  let files: { mime: string; data: string }[] = [];
  try {
    const body = await req.json();
    files = (Array.isArray(body?.files) ? body.files : []).slice(0, MAX_FILES)
      .map((f: any) => ({ mime: String(f?.mime ?? '').split(';')[0].trim(), data: String(f?.data ?? '').replace(/^data:[^,]+,/, '') }))
      .filter((f) => f.data && (/^image\/(jpeg|png|webp|heic|heif)$/.test(f.mime) || f.mime === 'application/pdf'));
  } catch {
    return reply({ error: 'bad_request' }, 400);
  }
  if (!files.length) return reply({ error: 'no_files' }, 400);
  if (files.reduce((n, f) => n + f.data.length, 0) > MAX_TOTAL_B64) return reply({ error: 'too_big' }, 413);

  const r = await geminiGenerate({
    model: Deno.env.get('GEMINI_MENU_MODEL'),
    parts: [...files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.data } })), { text: PROMPT }],
    json: true,
    maxOutputTokens: 8000,
    // Edge functions are cut off at ~150 s: geminiGenerate tries up to three models, so keep each try short
    // and answer "could not read" in time instead of the platform's error 546.
    timeoutMs: 40_000,
  });
  if (!r.text) return reply({ error: 'read_failed', detail: r.error }, 502);

  let parsed: any;
  try {
    parsed = JSON.parse(r.text.replace(/^```json\s*|```$/g, '').trim());
  } catch {
    return reply({ error: 'read_failed', detail: 'not json' }, 502);
  }
  const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };
  const str = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n);
  // Menus often print everything in CAPITALS ("BREAKFAST", "HOT DOG"): show them as "Breakfast", "Hot Dog".
  const nice = (v: string | null) => v && /[A-Z]/.test(v) && !/[a-z]/.test(v)
    ? v.toLowerCase().replace(/(^|[\s\-\/(&])([a-z])/g, (_m, sep, ch) => sep + ch.toUpperCase())
    : v;
  const seen = new Set<string>();
  // The model usually answers {"items":[...]} but sometimes a bare list or {"menu":[...]} / {"dishes":[...]}.
  const list = Array.isArray(parsed) ? parsed
    : [parsed?.items, parsed?.dishes, parsed?.menu, parsed?.menu_items].find((v) => Array.isArray(v)) ?? [];
  const items = list
    .map((i: any) => ({
      category: nice(str(i.category, 60)) || 'Menu',
      category_en: nice(str(i.category_en, 60) || null),
      name: nice(str(i.name)) as string,
      name_en: nice(str(i.name_en) || null),
      description: str(i.description, 400) || null,
      description_en: str(i.description_en, 400) || null,
      price: num(i.price),
      currency: String(i.currency).toUpperCase() === 'LBP' ? 'LBP' : 'USD',
    }))
    .filter((i: any) => i.name && !seen.has(`${i.category}|${i.name}|${i.price}`) && seen.add(`${i.category}|${i.name}|${i.price}`))
    .slice(0, 400);
  if (!items.length) console.error(`import-menu: nothing found. Model said: ${r.text?.slice(0, 300)}`);
  return reply({ items });
});
