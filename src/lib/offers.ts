import { supabase } from '@/lib/supabase';
import type { MenuItem } from '@/types/db';

/** A restaurant's own offer (migration 052): X% on chosen ISO weekdays (1 = Mon … 7 = Sun) between two dates. */
export type RestaurantOffer = {
  id: number;
  /** Optional reel for the offer, in the restaurants bucket (<slug>/offers/…). */
  video_path?: string | null;
  restaurant_id: string;
  pct: number;
  days: number[];
  starts_on: string;
  ends_on: string | null;
  applies_to: 'ALL' | 'CATEGORY' | 'ITEMS';
  category: string | null;
  item_ids: string[];
  note_ar: string | null;
  note_en: string | null;
  is_active: boolean;
  created_at: string;
};

export async function getOffers(restaurantId: string) {
  const { data } = await supabase.from('menu_offers').select('*').eq('restaurant_id', restaurantId).order('created_at', { ascending: false });
  return (data as RestaurantOffer[]) ?? [];
}

/** ISO weekday (1–7) of a 'YYYY-MM-DD' date. */
export const isoDow = (day: string) => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** Is the offer running on this Beirut date (and weekday)? */
export function offerLive(o: RestaurantOffer, today: string | null) {
  if (!o.is_active || !today) return false;
  if (o.starts_on > today || (o.ends_on && o.ends_on < today)) return false;
  return !o.days.length || o.days.includes(isoDow(today));
}

/** Best live offer % for a dish today (same rule as dish_offer_pct in the database). */
export function dishOfferPct(item: Pick<MenuItem, 'id' | 'category'>, offers: RestaurantOffer[], today: string | null) {
  let best = 0;
  for (const o of offers) {
    if (!offerLive(o, today)) continue;
    const hits = o.applies_to === 'ALL' || (o.applies_to === 'CATEGORY' && o.category === item.category) || (o.applies_to === 'ITEMS' && o.item_ids.includes(item.id));
    if (hits) best = Math.max(best, o.pct);
  }
  return best;
}

/** The price after the offer, rounded to 1,000 L.L. */
export const offerPrice = (price: number, pct: number) => (pct ? Math.round((price * (100 - pct)) / 100 / 1000) * 1000 : price);

const DAYS_AR = ['', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];
const DAYS_EN = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** "الاثنين – الخميس" / "Mon, Wed" / "every day". */
export function offerDaysLabel(days: number[], lang: string) {
  const names = lang === 'ar' ? DAYS_AR : DAYS_EN;
  if (!days.length || days.length === 7) return lang === 'ar' ? 'كل يوم' : lang === 'fr' ? 'tous les jours' : 'every day';
  const s = [...days].sort();
  const run = s.every((d, i) => i === 0 || d === s[i - 1] + 1);
  return run && s.length > 2 ? `${names[s[0]]} – ${names[s[s.length - 1]]}` : s.map((d) => names[d]).join(lang === 'ar' ? '، ' : ', ');
}
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
export const weekdayName = (d: number, lang: string) => (lang === 'ar' ? DAYS_AR : DAYS_EN)[d];

/** Public URL of an offer's video. */
export const offerVideoUrl = (path: string) => supabase.storage.from('restaurants').getPublicUrl(path).data.publicUrl;

/** An offer image (migration 089): shown on home and on the restaurant's page; never changes a price. */
export type RestaurantPoster = {
  id: number;
  restaurant_id: string;
  image_path: string;
  ends_on: string | null;
  is_active: boolean;
  menu_item_id: string | null;
  created_at: string;
};
export const posterUrl = (path: string) => supabase.storage.from('restaurants').getPublicUrl(path).data.publicUrl;
/** Still running on this Beirut date? */
export const posterLive = (p: RestaurantPoster, today: string | null) => p.is_active && (!p.ends_on || !today || p.ends_on >= today);
