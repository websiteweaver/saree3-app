import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { OrderChat } from '@/components/OrderChat';
import { Button } from '@/components/ui';
import { callPhone, openWhatsApp } from '@/lib/deeplinks';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';

type Captain = { driver_name: string | null; driver_phone: string | null; vehicle_type: string | null; plate_number: string | null };

/** The captain on the way: name, bike, call / WhatsApp, and the order chat. */
export function CaptainContact({ order, chat }: { order: Order; chat?: boolean }) {
  const { t, row } = useI18n();
  const [c, setC] = useState<Captain | null>(null);
  const active = order.status === 'ASSIGNED' || order.status === 'PICKED_UP';
  useEffect(() => {
    if (!active) return setC(null);
    supabase.rpc('restaurant_order_captain', { p_order: order.id }).then(({ data }) => setC(((data as Captain[]) ?? [])[0] ?? null));
  }, [order.id, order.status, order.driver_id]);
  if (!active) return null;
  const phone = (c?.driver_phone ?? '').replace(/[^\d+]/g, '');
  return (
    <View className="mt-2 gap-2 rounded-2xl bg-cream p-3">
      <Text className="font-bold text-navy">🏍️ {c?.driver_name ?? t('kitchen.findingCaptain')}{c?.plate_number ? ` · ${c.plate_number}` : ''}</Text>
      {phone ? (
        <View className={`${row} gap-2`}>
          <Button title={`📞 ${t('common.call')}`} variant="ghost" className="h-10 flex-1" onPress={() => callPhone(phone)} />
          <Button title="💬 WhatsApp" variant="ghost" className="h-10 flex-1" onPress={() => openWhatsApp(phone.replace(/^\+/, ''))} />
        </View>
      ) : null}
      {chat ? <OrderChat orderId={order.id} mode="client" active={active} /> : null}
    </View>
  );
}

