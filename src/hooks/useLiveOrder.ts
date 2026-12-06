import * as Notifications from 'expo-notifications';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import type { LatLng } from '@/lib/geo';
import type { Driver, Order, OrderPeople } from '@/types/db';

/**
 * Client-side live tracking: subscribes to the order row and — once assigned —
 * to the driver's GPS row. Keeps a breadcrumb trail for the polyline.
 */
export function useLiveOrder(orderId: string | undefined) {
  const [order, setOrder] = useState<Order | null>(null);
  const [driver, setDriver] = useState<Pick<Driver, 'id' | 'current_lat' | 'current_lng' | 'heading' | 'plate_number' | 'vehicle_type' | 'rating_avg'> | null>(null);
  const [driverProfile, setDriverProfile] = useState<{ full_name: string } | null>(null);
  const [trail, setTrail] = useState<LatLng[]>([]);
  const lastDriverId = useRef<string | null>(null);

  // Order row. Live updates can be missed (phone asleep, app in the background, weak signal),
  // so the row is also re-read when the app comes back, when a push about it arrives,
  // when the live channel drops, and every 15 s until the order is finished.
  useEffect(() => {
    if (!orderId) return;
    let finished = false;
    const reload = () =>
      supabase.from('orders').select('*').eq('id', orderId).single().then(({ data }) => {
        if (!data) return;
        finished = ['COMPLETED', 'CANCELLED'].includes((data as Order).status);
        setOrder(data as Order);
      });
    reload();
    const ch = supabase
      .channel(`order:${orderId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` }, (p) => {
        const o = p.new as Order;
        finished = ['COMPLETED', 'CANCELLED'].includes(o.status);
        setOrder((prev) => ({ ...(prev ?? {}), ...o }) as Order);
      })
      .subscribe((state) => {
        if (state === 'SUBSCRIBED' || state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') reload();
      });
    const timer = setInterval(() => {
      if (!finished) reload();
    }, 15000);
    const app = AppState.addEventListener('change', (st) => {
      if (st === 'active') reload();
    });
    const push =
      Platform.OS === 'web'
        ? null
        : Notifications.addNotificationReceivedListener((n) => {
            if ((n.request.content.data as { orderId?: string } | undefined)?.orderId === orderId) reload();
          });
    return () => {
      clearInterval(timer);
      app.remove();
      push?.remove();
      supabase.removeChannel(ch);
    };
  }, [orderId]);

  // Driver GPS
  const driverId = order?.driver_id ?? null;
  const active = order?.status === 'ASSIGNED' || order?.status === 'PICKED_UP';
  useEffect(() => {
    if (!driverId || !active) return;
    if (lastDriverId.current !== driverId) setTrail([]);
    lastDriverId.current = driverId;

    supabase
      .from('drivers')
      .select('id, current_lat, current_lng, heading, plate_number, vehicle_type, rating_avg')
      .eq('id', driverId)
      .single()
      .then(({ data }) => {
        if (!data) return;
        setDriver(data);
        if (data.current_lat != null) setTrail([{ latitude: Number(data.current_lat), longitude: Number(data.current_lng) }]);
      });
    // First name only; captains and customers talk through SAREE3, never by phone.
    supabase
      .rpc('order_people', { p_order_id: orderId })
      .maybeSingle()
      .then(({ data }) => {
        const p = data as OrderPeople | null;
        setDriverProfile(p?.driver_name ? { full_name: p.driver_name } : null);
      });

    const ch = supabase
      .channel(`driver-gps:${driverId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'drivers', filter: `id=eq.${driverId}` }, (p) => {
        const d = p.new as Driver;
        setDriver(d);
        if (d.current_lat != null && d.current_lng != null) {
          const pt = { latitude: Number(d.current_lat), longitude: Number(d.current_lng) };
          setTrail((t) => [...t.slice(-200), pt]);
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [driverId, active, orderId]);

  return { order, setOrder, driver, driverProfile, trail };
}
