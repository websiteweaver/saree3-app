// Send the same thing again.
//
// It re-opens the order screen with the old details filled in — same pickup,
// same drop-off, same notes and recipient — but the price is quoted fresh, so
// a trip that cost 300,000 in March is never silently charged at March's rate.
import { router } from 'expo-router';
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
