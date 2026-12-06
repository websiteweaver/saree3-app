import type { Language, MenuItem, Restaurant } from '@/types/db';
import { supabase } from './supabase';

/** Public URL of a logo in the 'restaurants' bucket (null when there's none yet). */
export function logoUrl(r: Pick<Restaurant, 'logo_path' | 'updated_at'>): string | null {
  if (!r.logo_path) return null;
  const { data } = supabase.storage.from('restaurants').getPublicUrl(r.logo_path);
  // updated_at busts the phone's image cache when the logo is replaced.
  return `${data.publicUrl}?v=${encodeURIComponent(r.updated_at)}`;
}

/** Public URL of the restaurant's full printed menu picture (null when none). */
export function menuImageUrl(r: Pick<Restaurant, 'menu_image_path' | 'updated_at'>): string | null {
  if (!r.menu_image_path) return null;
  const { data } = supabase.storage.from('restaurants').getPublicUrl(r.menu_image_path);
  return `${data.publicUrl}?v=${encodeURIComponent(r.updated_at)}`;
}

/** Public URL of a menu item's photo (null when it has none). */
export function itemImageUrl(i: Pick<MenuItem, 'image_path'>): string | null {
  if (!i.image_path) return null;
  return supabase.storage.from('restaurants').getPublicUrl(i.image_path).data.publicUrl;
}

export const restaurantName = (r: Pick<Restaurant, 'name' | 'name_ar'>, lang: Language) => (lang === 'ar' ? r.name_ar : r.name);
export const itemName = (i: Pick<MenuItem, 'name' | 'name_en'>, lang: Language) => (lang !== 'ar' && i.name_en ? i.name_en : i.name);
export const categoryName = (i: Pick<MenuItem, 'category' | 'category_en'>, lang: Language) =>
  lang !== 'ar' && i.category_en ? i.category_en : i.category;

/** Menu items grouped by section, in menu order. */
/** One section per category (never the same heading twice). Today's dishes come first. */
export function groupMenu(items: MenuItem[]) {
  const sections: { key: string; items: MenuItem[] }[] = [];
  const byKey = new Map<string, { key: string; items: MenuItem[] }>();
  for (const it of [...items].sort((a, b) => a.sort - b.sort)) {
    let sec = byKey.get(it.category);
    if (!sec) {
      sec = { key: it.category, items: [] };
      byKey.set(it.category, sec);
      sections.push(sec);
    }
    sec.items.push(it);
  }
  // Deals, offers, combos and pinned dishes first; then today's daily dishes; then the rest in menu order.
  const DEALS = /deal|offer|combo|bundle|special|عرض|عروض|وجب|كومبو|سبيشل/i;
  const first = (s: { key: string; items: MenuItem[] }) =>
    s.items.some((i) => i.pinned) || DEALS.test(s.key) || DEALS.test(s.items[0]?.category_en ?? '') ? 0
      : s.items.some((i) => i.daily) && s.key !== 'مقبلات' ? 1 : 2;
  // Sold-out dishes go to the end of their section (still shown, greyed, like other apps).
  for (const sec of sections) sec.items.sort((a, b) => Number(!a.is_available) - Number(!b.is_available) || Number(!!b.pinned) - Number(!!a.pinned));
  return sections.sort((a, b) => first(a) - first(b));
}

export type Basket = Record<string, number>; // menu item id → quantity

export function basketLines(basket: Basket, items: MenuItem[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return Object.entries(basket)
    .filter(([, q]) => q > 0)
    .map(([id, qty]) => ({ item: byId.get(id)!, qty }))
    .filter((l) => l.item);
}

export const basketTotal = (basket: Basket, items: MenuItem[]) =>
  basketLines(basket, items).reduce((sum, l) => sum + l.qty * Number(l.item.price_lbp), 0);

/**
 * The order notes the captain reads at the counter, always in Arabic so it
 * matches the restaurant's menu: "2× كريسبي (سندويش) — 700,000 ل.ل".
 */
export function basketNotes(basket: Basket, items: MenuItem[], extra: string) {
  const lines = basketLines(basket, items).map(({ item, qty }) => {
    const sameName = items.filter((i) => i.name === item.name).length > 1;
    const label = sameName ? `${item.name} (${item.category})` : item.name;
    return `${qty}× ${label} — ${(qty * Number(item.price_lbp)).toLocaleString('en-US')} ل.ل`;
  });
  return [...lines, extra.trim() ? `ملاحظة: ${extra.trim()}` : ''].filter(Boolean).join('\n');
}

/**
 * Pharmacies are switched off in the app, the web and every phone (Apple's guideline 5.1.1(ix): ordering medicine needs an
 * organization account). To bring them back: set this to false and re-activate the pharmacies (migration 086 turned them off).
 */
export const PHARMACY_HIDDEN = true;

/** The voice assistant is switched off for now (tab, home card and mic buttons). Set to false to bring it back. */
export const ASSISTANT_HIDDEN = true;

export async function listRestaurants(includeHidden = false) {
  let q = supabase.from('restaurants').select('*').order('sort').order('name');
  if (!includeHidden) q = q.eq('is_active', true);
  const { data } = await q;
  const rows = (data as Restaurant[]) ?? [];
  return PHARMACY_HIDDEN && !includeHidden ? rows.filter((r) => r.kind !== 'pharmacy') : rows;
}

/** Today's date in Beirut (from the server, so every phone agrees). */
export async function beirutToday(): Promise<string | null> {
  const { data } = await supabase.rpc('beirut_today');
  return data ? String(data) : null;
}

/** A daily dish is on the menu only on its day(s); every other dish always is. */
export function onTodaysMenu(i: Pick<MenuItem, 'daily' | 'available_on' | 'next_available_on'>, today: string | null) {
  return !i.daily || (!!today && (i.available_on === today || i.next_available_on === today));
}

/**
 * A restaurant's menu. `asCustomer` leaves out daily dishes that aren't on today's menu
 * (the database already hides them from customers; admins see everything, so their
 * phones filter here and show exactly what customers see).
 */
export async function getMenu(restaurantId: string, includeSoldOut = true, asCustomer = false) {
  let q = supabase.from('menu_items').select('*').eq('restaurant_id', restaurantId).order('sort');
  if (!includeSoldOut) q = q.eq('is_available', true);
  const [{ data }, today] = await Promise.all([q, asCustomer ? beirutToday() : Promise.resolve(null)]);
  const items = (data as MenuItem[]) ?? [];
  return asCustomer ? items.filter((i) => onTodaysMenu(i, today)) : items;
}

/**
 * Reads "33.89, 35.50" or a full Google Maps link. A place link carries the
 * restaurant's own pin as !3d<lat>!4d<lng>; @lat,lng is only where the map was
 * looking, so the pin wins when both are there.
 */
export function parseLatLng(text: string): { lat: number; lng: number } | null {
  const ok = (lat: number, lng: number) => (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null);
  const pin = text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (pin) return ok(Number(pin[1]), Number(pin[2]));
  const m = text.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  return m ? ok(Number(m[1]), Number(m[2])) : null;
}

/**
 * Same, but also opens short share links (maps.app.goo.gl/…, goo.gl/maps/…),
 * which only reveal the location after their redirect.
 */
export async function resolveLatLng(text: string): Promise<{ lat: number; lng: number } | null> {
  const direct = parseLatLng(text);
  if (direct) return direct;
  const url = text.match(/https?:\/\/\S+/)?.[0];
  if (!url || !/goo\.gl|google\.[a-z.]+\/maps|maps\.google/.test(url)) return null;
  try {
    const res = await fetch(url, { method: 'GET' });
    return parseLatLng(res.url) ?? parseLatLng(decodeURIComponent(res.url)) ?? parseLatLng(await res.text());
  } catch {
    return null;
  }
}

/** An emoji for a menu section, like the big delivery apps show next to each category. */
const SECTION_EMOJI: [RegExp, string][] = [
  [/deal|offer|combo|bundle|عرض|عروض|كومبو|وجب/i, '🔥'],
  [/burger|برغر|برجر/i, '🍔'],
  [/pizza|بيتزا/i, '🍕'],
  [/sushi|maki|nigiri|roll|سوشي/i, '🍣'],
  [/salad|سلط|فتوش|تبولة/i, '🥗'],
  [/sandwich|wrap|sub|ساندو|عرايس|لفّ|لف/i, '🥪'],
  [/shawarma|شاورما/i, '🌯'],
  [/pasta|italian|fettuccine|penne|باستا|معكرونة|إيطال/i, '🍝'],
  [/appeti|starter|mezz|fries|مقبلات|مازة|بطاطا/i, '🍟'],
  [/kid|أطفال|ولاد/i, '🧒'],
  [/grill|bbq|meat|kebab|steak|مشاوي|مشوي|لحم|كباب|ستيك/i, '🍢'],
  [/chicken|wing|crispy|دجاج|فروج|جوانح/i, '🍗'],
  [/fish|sea|shrimp|سمك|بحري|قريدس/i, '🐟'],
  [/soup|شوربة|حساء/i, '🍲'],
  [/main|plate|platter|dish|daily|أطباق|طبق|طبخ|يومي|أكل بيت/i, '🍽️'],
  [/breakfast|فطور|منقوش|مناقيش|man2ouch|saj|صاج/i, '🥙'],
  [/dessert|sweet|cake|crepe|waffle|حلو|حلويات|كيك|كريب/i, '🍰'],
  [/ice cream|بوظة|آيس/i, '🍨'],
  [/coffee|قهوة|كافيه/i, '☕'],
  [/drink|beverage|juice|soda|مشروب|عصير|عصاير/i, '🥤'],
  [/side|extra|add|sauce|إضاف|صوص/i, '➕'],
  [/medic|pharm|دوا|أدوية|صيدل/i, '💊'],
  [/baby|طفل|بيبي/i, '🍼'],
  [/beauty|skin|care|عناية|تجميل/i, '🧴'],
];
export const sectionEmoji = (...names: (string | null | undefined)[]) => {
  const text = names.filter(Boolean).join(' ');
  return SECTION_EMOJI.find(([re]) => re.test(text))?.[1] ?? '🍴';
};
