import { useEffect, useRef, useState } from 'react';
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

  // Order row
  useEffect(() => {
    if (!orderId) return;
    supabase.from('orders').select('*').eq('id', orderId).single().then(({ data }) => setOrder(data as Order));
    const ch = supabase
      .channel(`order:${orderId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` }, (p) =>
        setOrder(p.new as Order),
      )
      .subscribe();
    return () => {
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
