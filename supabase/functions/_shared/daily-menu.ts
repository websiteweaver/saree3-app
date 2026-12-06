import { geminiGenerate } from './gemini.ts';
// Daily menus by WhatsApp: a kitchen that cooks different dishes every day sends
// its flyer photo to the SAREE3 WhatsApp number. The photo is read by the model
// (Gemini first, Claude as backup), and today's dishes and prices go straight
// into the app. Only restaurants that already have "daily" dishes are handled
// this way, so a burger place sending a photo is never mistaken for a menu.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { decodeImage, encodeJpeg, type Pixels, squareCut } from './pixels.ts';
import { downloadMedia } from './whatsapp.ts';

/** box: where the dish's photo is on the flyer, [ymin, xmin, ymax, xmax] on a 0–1000 scale. */
export type ReadDish = { name_ar: string; name_en?: string; note?: string; amount: number; currency: 'LBP' | 'USD'; section: 'daily' | 'fixed'; box?: [number, number, number, number] };

const PROMPT = `This is a Lebanese restaurant's menu flyer for today.
List every dish with its price. Answer with JSON only, no other text:
{"day":"wednesday","dishes":[{"name_ar":"…","name_en":"…","amount":650,"currency":"LBP","section":"daily","box":[120,40,300,480]}]}
Rules:
- name_ar: the dish name exactly as written in Arabic.
- name_en: an accurate English name of the dish. Translate each word correctly and keep Lebanese dish names
  as they are said: قريدس = shrimp, فخاد/فخاذ = chicken thighs, اسكالوب = escalope, مغربية = Moghrabieh,
  بامية = okra, لوبيا = green beans, هندبة = Hindbeh, مغمس = Maghmous, كبة = Kibbeh, بزيت = in oil.
  Never guess a different dish (e.g. never call shrimp "kofta").
- amount: the number as written. "650 L.B" or "650 L.L" → 650, currency "LBP". "400,000 L.L" → 400000, "LBP". "$10" → 10, "USD".
- section: "fixed" for dishes under a heading like مقبلات / appetizers / salads / drinks (things on the menu every day);
  "daily" for the main dishes of the day.
- box: the photo of THAT dish on the flyer (the tray, plate or bowl of food that its label or arrow points to),
  as [ymin, xmin, ymax, xmax] scaled 0–1000 of the image height/width. Tight around the food, not the text.
  If one tray holds two dishes in separate compartments, box only that dish's compartment.
  When there are no arrows, match by what the food looks like (shrimp, chicken, pasta, okra…), not by position.
  Each photo belongs to one dish only. Use null when no photo clearly shows that dish — a missing photo is
  better than a wrong one.
- day: the weekday the menu is for, in English lowercase, if it is written (e.g. "Wednesday", "الأربعاء", "يوم الثلاثاء"); otherwise null.
- Skip anything without a readable price. Never invent dishes.`;

const TEXT_PROMPT = `This is a Lebanese restaurant's menu for today, sent as a WhatsApp message.
List every dish with its price. Answer with JSON only, no other text:
{"day":"tuesday","dishes":[{"name_ar":"…","name_en":"…","note":"…","amount":650,"currency":"LBP","section":"daily"}]}
Rules:
- name_ar: the dish name in Arabic, without emojis, prices or sides.
- name_en: an accurate English name of the dish. Translate each word correctly and keep Lebanese dish names
  as they are said: قريدس = shrimp, فخاد/فخاذ = chicken thighs, اسكالوب = escalope, مغربية = Moghrabieh,
  بامية = okra, لوبيا = green beans, هندبة = Hindbeh, مغمس = Maghmous, كبة = Kibbeh, بزيت = in oil.
  Never guess a different dish (e.g. never call shrimp "kofta").
- note: what comes with it, in Arabic, if written (e.g. "مع سلطة أو لبن"); otherwise null.
- amount: the number as written. "700L.B" or "700 L.L" → 700, currency "LBP". "400,000 L.L" → 400000, "LBP". "$10" → 10, "USD".
- section: "fixed" for dishes under a heading like مقبلات / appetizers / salads / drinks;
  "daily" for the main dishes of the day (e.g. under أطباقنا الرئيسية / أطباق اليوم).
- day: the weekday the menu is for, in English lowercase, if it is written (e.g. "Wednesday", "الأربعاء", "يوم الثلاثاء"); otherwise null.
- Ignore the address, opening hours and phone numbers. Never invent dishes.`;

/** A WhatsApp text that is clearly a priced menu (3+ lines with a price), not a chat message. */
export function looksLikeMenu(text: string): boolean {
  const priced = text.split('\n').filter((l) => /\d[\d,.]*\s*(L\.?\s?B|L\.?\s?L|ل\.?\s?ل|LBP|\$|USD|ألف)/i.test(l) || /\$\s*\d/.test(l));
  return priced.length >= 3;
}

type ModelInput = { b64: string; mime: string } | { text: string };

async function askModel(input: ModelInput): Promise<{ text: string; by: 'claude' | 'gemini' }> {
  const isText = 'text' in input;
  const gemini = Deno.env.get('GEMINI_API_KEY');
  const claude = Deno.env.get('ANTHROPIC_API_KEY');
  const errors: string[] = [];

  // Claude first: it has read the kitchens' flyers reliably. Gemini as backup. Each call has a time
  // limit, so a stuck request can't use up the function's 150 seconds and leave the kitchen without a reply.
  const askClaude = async () => {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': claude!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-haiku-4-5-20251001',
        max_tokens: 3000,
        messages: [{ role: 'user', content: isText
          ? [{ type: 'text', text: `${TEXT_PROMPT}\n\nThe menu:\n${input.text}` }]
          : [
            // A PDF menu goes in as a document, a flyer as an image.
            input.mime === 'application/pdf'
              ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: input.b64 } }
              : { type: 'image', source: { type: 'base64', media_type: input.mime, data: input.b64 } },
            { type: 'text', text: PROMPT },
          ] }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const out = await res.json();
    const text = (out.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    if (!text.trim()) throw new Error('anthropic: empty answer');
    return text;
  };
  const askGemini = async () => {
    const r = await geminiGenerate({
      model: Deno.env.get('GEMINI_MENU_MODEL'),
      parts: isText
        ? [{ text: `${TEXT_PROMPT}\n\nThe menu:\n${input.text}` }]
        : [{ inlineData: { mimeType: input.mime!, data: input.b64! } }, { text: PROMPT }],
      json: true,
      maxOutputTokens: 4096,
      timeoutMs: 45_000,
    });
    if (!r.text) throw new Error(`gemini: ${r.error ?? 'empty answer'}`);
    return r.text;
  };

  for (const [name, on, ask] of [['claude', !!claude, askClaude], ['gemini', !!gemini, askGemini]] as const) {
    if (!on) continue;
    try {
      return { text: await ask(), by: name };
    } catch (e) {
      errors.push(`${name}: ${String(e).slice(0, 300)}`);
    }
  }
  throw new Error(errors.join(' | ') || 'no model configured');
}

const BOX_PROMPT = (names: string[]) => `This is a Lebanese home kitchen's menu flyer. These dishes are written on it:
${names.map((n, i) => `${i}. ${n}`).join('\n')}
For each dish, find the PHOTO of its food on the flyer (the tray, plate or bowl its label or arrow points to).
Answer with JSON only: {"boxes":[{"i":0,"box":[ymin,xmin,ymax,xmax]}]} on a 0–1000 scale of the image height/width.
- Tight around the food only: never the title, the day, the logo, decorations, text labels or people.
- If one tray holds two dishes in separate compartments, box only that dish's compartment.
- Each photo belongs to one dish. Use "box": null when no photo clearly shows that dish — a missing photo is better than a wrong one.`;

/** Where each dish's photo is on the flyer. Gemini is trained to locate things in pictures; Claude's boxes land
 *  on the wrong part of the flyer, so when Claude read the menu, Gemini finds the photos. No Gemini → no crops. */
async function findBoxes(b64: string, mime: string, names: string[]): Promise<Array<ReadDish['box']>> {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key || !names.length) return names.map(() => undefined);
  try {
    const r = await geminiGenerate({
      model: Deno.env.get('GEMINI_MENU_MODEL'),
      parts: [{ inlineData: { mimeType: mime, data: b64 } }, { text: BOX_PROMPT(names) }],
      json: true,
      maxOutputTokens: 2048,
      timeoutMs: 35_000,
    });
    if (!r.text) throw new Error(`gemini: ${r.error}`);
    const text = r.text;
    const list = (JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))?.boxes ?? []) as any[];
    return names.map((_, i) => validBox(list.find((b) => Number(b?.i) === i)?.box));
  } catch (e) {
    console.error('daily menu: boxes', String(e).slice(0, 200));
    return names.map(() => undefined);
  }
}

/** From this hour (Beirut) a menu with no day written on it is taken as tomorrow's. */
const EVENING_HOUR = 15;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** Weekday of a YYYY-MM-DD date (the date itself, no time zone involved). */
const weekday = (iso: string) => DAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function parseMenu(text: string): { dishes: ReadDish[]; day: string | null } {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  const parsed = JSON.parse(json) ?? {};
  const day = typeof parsed.day === 'string' && DAYS.includes(parsed.day.toLowerCase()) ? parsed.day.toLowerCase() : null;
  const raw = parsed.dishes ?? [];
  const dishes = (raw as any[])
    .map((d) => ({
      name_ar: String(d.name_ar ?? '').trim(),
      name_en: d.name_en ? String(d.name_en).trim() : undefined,
      note: d.note ? String(d.note).trim() : undefined,
      amount: Number(String(d.amount ?? '').replace(/[^\d.]/g, '')),
      currency: String(d.currency).toUpperCase() === 'USD' ? ('USD' as const) : ('LBP' as const),
      section: d.section === 'fixed' ? ('fixed' as const) : ('daily' as const),
      box: validBox(d.box),
    }))
    .filter((d) => d.name_ar && d.amount > 0);
  dropShared(dishes);
  return { dishes, day };
}

/** The same photo never goes on two dishes: when two boxes mostly overlap, both are dropped. */
function dropShared(dishes: ReadDish[]) {
  for (const a of dishes) for (const b of dishes) {
    if (a !== b && a.box && b.box && overlap(a.box, b.box) > 0.5) { a.box = undefined; b.box = undefined; }
  }
}

/** How much two boxes overlap (0 = not at all, 1 = the same). */
function overlap(a: [number, number, number, number], b: [number, number, number, number]): number {
  const h = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const w = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = h * w;
  const area = (x: typeof a) => (x[2] - x[0]) * (x[3] - x[1]);
  return inter / Math.min(area(a), area(b));
}

function validBox(b: unknown): ReadDish['box'] {
  if (!Array.isArray(b) || b.length !== 4) return undefined;
  const [y0, x0, y1, x1] = b.map(Number);
  if (![y0, x0, y1, x1].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000)) return undefined;
  if (y1 - y0 < 30 || x1 - x0 < 30) return undefined;
  if ((y1 - y0) * (x1 - x0) > 450_000) return undefined; // more than ~45% of the flyer: not one dish
  return [y0, x0, y1, x1];
}

/** A square photo of the dish, cut from the flyer around its box (centre of a wide tray). */
const MIN_PHOTO_PX = 180;
/** Null when the food is too small on the flyer to make a clear photo (better none than a blurry one). */
function cutDish(flyer: Pixels, box: NonNullable<ReadDish['box']>): Uint8Array | null {
  const W = flyer.width, H = flyer.height;
  const x0 = (box[1] / 1000) * W, x1 = (box[3] / 1000) * W;
  const y0 = (box[0] / 1000) * H, y1 = (box[2] / 1000) * H;
  const side = Math.round(Math.min(Math.min(x1 - x0, y1 - y0), W, H));
  if (side < MIN_PHOTO_PX) return null;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const x = Math.round(Math.min(Math.max(cx - side / 2, 0), W - side));
  const y = Math.round(Math.min(Math.max(cy - side / 2, 0), H - side));
  // Keep the flyer's own sharpness: shrink big cuts to 600 px, never enlarge small ones.
  return encodeJpeg(squareCut(flyer, x, y, side, Math.min(side, 600)), 88);
}

/** Same dish even if written slightly differently: no spaces, no "ال", one form of each letter, تشيكوفتا = شيكوفتا. */
export function dishKey(s: string): string {
  // Kept identical to public.dish_key() in the database.
  return s
    .toLowerCase()
    .replace(/\([^)]*\)/g, '') // notes in brackets
    .replace(/[ً-ْـ]/g, '') // harakat, tatweel
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[غخ]/g, 'خ')
    .replace(/(^|\s)ال/g, '$1').replace(/(^|\s)تش/g, '$1ش')
    .replace(/[\s!-/:-@[-`{-~،؛؟–—]/g, '');
}

const toLbp = (d: ReadDish, rate: number) =>
  d.currency === 'USD' ? Math.round(d.amount * rate) : d.amount < 10000 ? Math.round(d.amount * 1000) : Math.round(d.amount);

export type NeedsPhoto = { id: string; name: string; name_en?: string | null; note?: string | null };
export type DailyResult = { ok: true; restaurant: string; slug: string; day: 'today' | 'tomorrow'; today: Array<{ name: string; lbp: number; isNew: boolean }>; photos: number; needsPhoto: NeedsPhoto[] } | { ok: false; error: string };

/**
 * The restaurant (if any) this WhatsApp number belongs to, when it runs a daily menu.
 * Matched on the last 8 digits so 76862544 and 96176862544 are the same number.
 */
export async function dailyRestaurantFor(supabase: SupabaseClient, phone: string) {
  const tail = phone.replace(/\D/g, '').slice(-8);
  if (tail.length < 7) return null;
  const { data: rows } = await supabase.from('restaurant_private').select('restaurant_id, notify_whatsapp, other_whatsapp');
  const hit = (rows ?? []).find((r: any) => [r.notify_whatsapp, ...(r.other_whatsapp ?? [])]
    .some((n: unknown) => String(n ?? '').replace(/\D/g, '').slice(-8) === tail));
  if (!hit) return null;
  // Only kitchens marked as running a menu of the day (restaurants.daily_menu): a fixed menu is never replaced.
  const { data: r } = await supabase.from('restaurants').select('id, name, name_ar, daily_menu').eq('id', hit.restaurant_id).single();
  if (!r?.daily_menu) return null;
  return r as { id: string; name: string; name_ar: string };
}

/**
 * An admin (SAREE3 team) forwarding a kitchen's menu from their own WhatsApp: which restaurant
 * it is for. With one daily-menu kitchen it is that one; with several, the one whose name is
 * written in the message or the photo's caption. Null when the sender isn't an admin, or the
 * restaurant can't be told (then `ask` says so).
 */
export async function forwardedMenuRestaurant(supabase: SupabaseClient, phone: string, text: string) {
  const tail = phone.replace(/\D/g, '').slice(-8);
  if (tail.length < 7) return null;
  const { data: admins } = await supabase.from('profiles').select('phone_number').eq('role', 'admin');
  const isAdmin = (admins ?? []).some((a: any) => String(a.phone_number ?? '').replace(/\D/g, '').slice(-8) === tail);
  if (!isAdmin) return null;
  const { data: places } = await supabase.from('restaurants').select('id, name, name_ar').eq('daily_menu', true).eq('is_active', true);
  if (!places?.length) return null;
  const list = (places ?? []) as Array<{ id: string; name: string; name_ar: string }>;
  if (list.length === 1) return { place: list[0], ask: false };
  const said = dishKey(text);
  const named = list.find((p) => said.includes(dishKey(p.name_ar)) || said.includes(dishKey(p.name)));
  return named ? { place: named, ask: false } : { place: null, ask: true, names: list.map((p) => p.name_ar) };
}

/**
 * Reads today's menu (a flyer photo, or a menu typed in a WhatsApp message) and makes it the
 * restaurant's menu for today: the dishes on it on, yesterday's off.
 */
export async function applyDailyMenu(
  supabase: SupabaseClient, restaurantId: string,
  source: { mediaId: string } | { text: string } | { bytes: Uint8Array; mime: string },
): Promise<DailyResult> {
  let bytes: Uint8Array | null = null;
  let input: ModelInput;
  if ('mediaId' in source || 'bytes' in source) {
    let mime: string;
    if ('mediaId' in source) {
      const media = await downloadMedia(source.mediaId);
      if (!media.bytes) return { ok: false, error: media.error ?? 'download failed' };
      mime = (media.mime ?? 'image/jpeg').split(';')[0].trim();
      bytes = new Uint8Array(media.bytes);
    } else {
      mime = source.mime;
      bytes = source.bytes;
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    input = { b64: btoa(bin), mime };
  } else {
    input = { text: source.text };
  }

  let dishes: ReadDish[];
  let menuDay: string | null;
  try {
    const read = await askModel(input);
    ({ dishes, day: menuDay } = parseMenu(read.text));
    if ('b64' in input && read.by === 'claude' && input.mime !== 'application/pdf') {
      const boxes = await findBoxes(input.b64, input.mime, dishes.map((d) => d.name_ar));
      dishes.forEach((d, i) => { d.box = boxes[i]; });
      dropShared(dishes);
    }
  } catch (e) {
    return { ok: false, error: `read: ${String(e).slice(0, 200)}` };
  }
  if (!dishes.some((d) => d.section === 'daily')) return { ok: false, error: 'no dishes found' };

  const [{ data: items }, { data: todayRow }, { data: place }] = await Promise.all([
    supabase.from('menu_items').select('id, name, name_en, description, image_path, price_lbp, daily, available_on, next_available_on, sort, category').eq('restaurant_id', restaurantId),
    supabase.rpc('beirut_today'),
    supabase.from('restaurants').select('slug').eq('id', restaurantId).single(),
  ]);
  const { data: settings } = await supabase.from('app_settings').select('usd_rate_lbp').eq('id', 1).single();
  const rate = Number(settings?.usd_rate_lbp ?? 89500);
  const today = String(todayRow);
  // Tomorrow's menu sent ahead: its day is written on it, or no day is written and it's sent
  // in the evening (kitchens send the next day's menu the night before). It goes on tomorrow's
  // date and today's menu is left alone. Otherwise it is today's menu.
  const tomorrow = addDays(today, 1);
  const beirutHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Beirut', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const forTomorrow = menuDay
    ? menuDay === weekday(tomorrow) && menuDay !== weekday(today)
    : beirutHour >= EVENING_HOUR;
  const target = forTomorrow ? tomorrow : today;
  const dateField = forTomorrow ? 'next_available_on' : 'available_on';

  const byKey = new Map((items ?? []).map((it: any) => [dishKey(it.name), it]));
  let sort = Math.max(100, ...(items ?? []).map((i: any) => Number(i.sort))) + 1;

  // Each dish gets a photo cut from the flyer when it has a clear one; otherwise it keeps its photo.
  let flyer: Pixels | null = null;
  if (bytes && 'mime' in input && /^image\//.test(input.mime ?? '')) {
    try {
      flyer = decodeImage(bytes);
    } catch (e) {
      console.error('daily menu: flyer image not decoded', String(e));
    }
  }
  const stamp = Date.now();
  let photos = 0;
  const photoFor = async (d: ReadDish, i: number): Promise<string | null> => {
    if (!flyer || !d.box) return null;
    // A photo the team uploaded for this dish (items/…) is better than a cut from today's flyer: keep it.
    const had = byKey.get(dishKey(d.name_ar))?.image_path;
    if (had && !had.includes('/daily/')) return null;
    try {
      const jpg = cutDish(flyer, d.box);
      if (!jpg) return null;
      const path = `${place?.slug ?? restaurantId}/daily/${target}/${stamp}-${i}.jpg`;
      const { error } = await supabase.storage.from('restaurants').upload(path, jpg, { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
      photos++;
      return path;
    } catch (e) {
      console.error('daily menu: photo', d.name_ar, String(e));
      return null;
    }
  };

  // Every dish on the menu (main dishes and appetizers) is on for that day; the rest come off.
  const onMenu = new Set<string>();
  const report: Array<{ name: string; lbp: number; isNew: boolean }> = [];
  const needsPhoto: NeedsPhoto[] = [];
  for (const [i, d] of dishes.entries()) {
    const price = toLbp(d, rate);
    const existing = byKey.get(dishKey(d.name_ar));
    const image = await photoFor(d, i);
    const category = d.section === 'fixed'
      ? { category: 'مقبلات', category_en: 'Appetizers' }
      : { category: 'أطباق اليوم', category_en: "Today's dishes" };
    if (existing) {
      if (onMenu.has(existing.id)) continue;
      await supabase.from('menu_items').update({
        price_lbp: price, daily: true, is_available: true, [dateField]: target, ...category,
        ...(d.name_en && !existing.name_en ? { name_en: d.name_en } : {}),
        ...(image ? { image_path: image } : {}), ...(d.note ? { description: d.note } : {}),
      }).eq('id', existing.id);
      onMenu.add(existing.id);
      report.push({ name: existing.name, lbp: price, isNew: false });
      if (!image && !existing.image_path) needsPhoto.push({ id: existing.id, name: existing.name, name_en: existing.name_en ?? d.name_en, note: d.note ?? existing.description });
    } else {
      const { data: row, error } = await supabase.from('menu_items').insert({
        restaurant_id: restaurantId, ...category,
        name: d.name_ar, name_en: d.name_en ?? null, description: d.note ?? null, price_lbp: price,
        sort: sort++, daily: true, [dateField]: target, image_path: image,
      }).select('id').single();
      let id = row?.id as string | undefined;
      if (!id && error?.code === '23505') {
        // Already there (same dish written differently, or the menu was forwarded twice at once).
        const { data: same } = await supabase.rpc('find_daily_dish', { p_restaurant: restaurantId, p_name: d.name_ar });
        if (same) {
          id = String(same);
          await supabase.from('menu_items').update({
            price_lbp: price, is_available: true, [dateField]: target, ...(image ? { image_path: image } : {}),
          }).eq('id', id);
        }
      }
      if (id) onMenu.add(id);
      report.push({ name: d.name_ar, lbp: price, isNew: !!row?.id });
      if (row?.id && !image) needsPhoto.push({ id: row.id, name: d.name_ar, name_en: d.name_en, note: d.note });
    }
  }
  // Dishes that were on this day's menu but aren't on the new one come off.
  const stale = (items ?? []).filter((it: any) => it[dateField] === target && !onMenu.has(it.id)).map((it: any) => it.id);
  if (stale.length) await supabase.from('menu_items').update({ [dateField]: null }).in('id', stale);
  // A corrected menu for today also replaces the one sent ahead last night (saved as next_available_on = today).
  if (!forTomorrow) {
    const ahead = (items ?? []).filter((it: any) => it.next_available_on === today && !onMenu.has(it.id)).map((it: any) => it.id);
    if (ahead.length) await supabase.from('menu_items').update({ next_available_on: null }).in('id', ahead);
  }

  return { ok: true, restaurant: restaurantId, slug: place?.slug ?? restaurantId, day: forTomorrow ? 'tomorrow' : 'today', today: report, photos, needsPhoto };
}
