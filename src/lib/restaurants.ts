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
export const itemName = (i: Pick<MenuItem, 'name' | 'name_en'>, lang: Language) => (lang === 'en' && i.name_en ? i.name_en : i.name);
export const categoryName = (i: Pick<MenuItem, 'category' | 'category_en'>, lang: Language) =>
  lang === 'en' && i.category_en ? i.category_en : i.category;

/** Menu items grouped by section, in menu order. */
export function groupMenu(items: MenuItem[]) {
  const sections: { key: string; items: MenuItem[] }[] = [];
  for (const it of [...items].sort((a, b) => a.sort - b.sort)) {
    const last = sections[sections.length - 1];
    if (last && last.key === it.category) last.items.push(it);
    else sections.push({ key: it.category, items: [it] });
  }
  return sections;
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

export async function listRestaurants(includeHidden = false) {
  let q = supabase.from('restaurants').select('*').order('sort').order('name');
  if (!includeHidden) q = q.eq('is_active', true);
  const { data } = await q;
  return (data as Restaurant[]) ?? [];
}

export async function getMenu(restaurantId: string, includeSoldOut = true) {
  let q = supabase.from('menu_items').select('*').eq('restaurant_id', restaurantId).order('sort');
  if (!includeSoldOut) q = q.eq('is_available', true);
  const { data } = await q;
  return (data as MenuItem[]) ?? [];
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
