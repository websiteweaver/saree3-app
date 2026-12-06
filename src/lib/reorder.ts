// Send the same thing again.
//
// It re-opens the order screen with the old details filled in — same pickup,
// same drop-off, same notes and recipient — but the price is quoted fresh, so
// a trip that cost 300,000 in March is never silently charged at March's rate.
import { router } from 'expo-router';
import type { CartLine, CartPlace } from '@/providers/CartProvider';
import type { MenuItem, Order, Restaurant } from '@/types/db';
import { beirutToday, onTodaysMenu } from './restaurants';
import { supabase } from './supabase';

type Source = {
  service_type: string;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_address: string;
  dropoff_lat: number;
  dropoff_lng: number;
  package_notes: string | null;
  store_name: string | null;
  item_price_amount: number | null;
  item_currency: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  payment_method: string | null;
};

export async function reorder(orderId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('reorder_source', { p_order_id: orderId });
  const o = data as Source | null;
  if (error || !o) return false;

  router.push({
    pathname: '/client/new-order',
    params: {
      service: o.service_type,
      pLat: String(o.pickup_lat),
      pLng: String(o.pickup_lng),
      pAddr: o.pickup_address,
      dLat: String(o.dropoff_lat),
      dLng: String(o.dropoff_lng),
      dAddr: o.dropoff_address,
      notes: o.package_notes ?? '',
      store: o.store_name ?? '',
      goods: o.item_price_amount ? String(o.item_price_amount) : '',
      gcur: o.item_currency ?? '',
      rname: o.recipient_name ?? '',
      rphone: o.recipient_phone ?? '',
      repeatOf: orderId,
    },
  });
  return true;
}

/**
 * A restaurant order again: the same dishes back in the cart, at today's
 * prices, minus anything that left the menu or is sold out today.
 */
export async function cartFromOrder(
  order: Pick<Order, 'restaurant_id' | 'cart_items'>,
): Promise<{ place: CartPlace; lines: CartLine[]; missing: number } | null> {
  const wanted = order.cart_items ?? [];
  if (!order.restaurant_id || !wanted.length) return null;
  const [{ data: place }, { data: items }, today] = await Promise.all([
    supabase.from('restaurants').select('*').eq('id', order.restaurant_id).eq('is_active', true).maybeSingle(),
    supabase.from('menu_items').select('*').in('id', wanted.map((w) => w.id)),
    beirutToday(),
  ]);
  if (!place) return null;
  const byId = new Map(((items as MenuItem[]) ?? []).map((i) => [i.id, i]));
  const lines: CartLine[] = [];
  for (const w of wanted) {
    const it = byId.get(w.id);
    if (!it || !it.is_available || !onTodaysMenu(it, today)) continue;
    lines.push({ id: it.id, name: it.name, name_en: it.name_en, category: it.category, price_lbp: Number(it.price_lbp), image_path: it.image_path, qty: w.qty });
  }
  return { place: place as Restaurant, lines, missing: wanted.length - lines.length };
}
