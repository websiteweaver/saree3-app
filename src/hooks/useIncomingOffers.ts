import { useCallback, useEffect, useState } from 'react';
import { ringNewOffer } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import type { Order, OrderOffer } from '@/types/db';

export type IncomingOffer = { offer: OrderOffer; order: Order };

/** Driver side: listens for new offers (Supabase Realtime) and loads the order for the alert modal. */
export function useIncomingOffers(driverId: string | undefined, enabled: boolean, ringText: (o: Order) => [string, string]) {
  const [queue, setQueue] = useState<IncomingOffer[]>([]);

  const load = useCallback(async (offer: OrderOffer) => {
    if (offer.response !== 'SENT' || new Date(offer.expires_at).getTime() < Date.now()) return;
    const { data } = await supabase.from('orders').select('*').eq('id', offer.order_id).single();
    if (!data || data.status !== 'PENDING') return;
    const order = data as Order;
    setQueue((q) => (q.some((x) => x.offer.id === offer.id) ? q : [...q, { offer, order }]));
    const [title, body] = ringText(order);
    ringNewOffer(title, body, order.id);
  }, [ringText]);

  useEffect(() => {
    if (!driverId || !enabled) {
      setQueue([]);
      return;
    }
    // Catch offers that arrived while the screen was closed.
    supabase
      .from('order_offers')
      .select('*')
      .eq('driver_id', driverId)
      .eq('response', 'SENT')
      .gt('expires_at', new Date().toISOString())
      .then(({ data }) => (data as OrderOffer[] | null)?.forEach(load));

    const ch = supabase
      .channel(`offers:${driverId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_offers', filter: `driver_id=eq.${driverId}` }, (p) =>
        load(p.new as OrderOffer),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'order_offers', filter: `driver_id=eq.${driverId}` }, (p) => {
        const o = p.new as OrderOffer;
        if (o.response !== 'SENT') setQueue((q) => q.filter((x) => x.offer.id !== o.id));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [driverId, enabled, load]);

  const dismiss = (offerId: number) => setQueue((q) => q.filter((x) => x.offer.id !== offerId));
  return { current: queue[0] ?? null, dismiss };
}
