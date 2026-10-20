import { useEffect, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import type { IncomingOffer } from '@/hooks/useIncomingOffers';
import { formatKm, formatLbp } from '@/lib/format';
import { useI18n } from '@/providers/LanguageProvider';
import { OrderMoney } from './OrderMoney';
import { Button, Row, useAndroidBottomInset } from './ui';

type Props = {
  incoming: IncomingOffer | null;
  onAccept: (orderId: string) => Promise<void>;
  onDecline: (orderId: string, offerId: number) => void;
};

/** Full-screen dispatch alert with a 30-second countdown. */
export function IncomingOrderModal({ incoming, onAccept, onDecline }: Props) {
  const { t, lang } = useI18n();
  const navBar = useAndroidBottomInset();
  const [now, setNow] = useState(Date.now());
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    if (!incoming) return;
    const i = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(i);
  }, [incoming]);

  const expiresAt = incoming ? new Date(incoming.offer.expires_at).getTime() : 0;
  const created = incoming ? new Date(incoming.offer.created_at).getTime() : 0;
  const total = Math.max(expiresAt - created, 1);
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const pct = Math.max(0, Math.min(1, (expiresAt - now) / total));

  useEffect(() => {
    if (incoming && left === 0) onDecline(incoming.order.id, incoming.offer.id);
  }, [left, incoming]);

  if (!incoming) return null;
  const { order, offer } = incoming;
  const isStore = order.service_type === 'STORE_ORDER';
  const title = order.service_type === 'URGENT' ? t('ride.newRide') : isStore ? t('driver.newStoreOrder') : t('driver.newOrder');
  const cashToCollect = order.payment_method === 'CASH' ? order.total_lbp : 0;

  return (
    <Modal visible transparent animationType="slide">
      <View className="flex-1 justify-end bg-navy-deep/70">
        <View className="rounded-t-[32px] bg-white p-6" style={{ paddingBottom: 40 + navBar }}>
          <View className="h-2 overflow-hidden rounded-full bg-navy/10">
            <View style={{ width: `${pct * 100}%` }} className={`h-2 rounded-full ${left <= 10 ? 'bg-danger' : 'bg-brand'}`} />
          </View>
          <Row className="mt-4 justify-between">
            <Text className="text-2xl font-black text-navy">{title}</Text>
            <View className="h-14 w-14 items-center justify-center rounded-full bg-brand">
              <Text className="text-lg font-black text-navy-deep">{t('driver.secondsLeft', { s: left })}</Text>
            </View>
          </Row>

          <Row className="mt-4 gap-3">
            <View className="flex-1 rounded-2xl bg-brand-light p-3">
              <Text className="text-xs font-semibold text-navy-soft">{t('driver.payout')}</Text>
              <Text className="text-xl font-black text-navy">{formatLbp(order.driver_payout_lbp, lang)}</Text>
            </View>
            <View className="flex-1 rounded-2xl bg-cream p-3">
              <Text className="text-xs font-semibold text-gray-500">📍 {t('driver.away', { km: formatKm(offer.distance_km, lang) })}</Text>
              <Text className="text-xl font-black text-navy">{formatKm(order.distance_km, lang)}</Text>
            </View>
          </Row>

          <View className="mt-4 gap-2">
            <Text numberOfLines={3} className="text-base text-navy">🟠 {order.pickup_address}</Text>
            <Text numberOfLines={3} className="text-base text-navy">🔵 {order.dropoff_address}</Text>
            {order.package_notes && order.package_notes !== '🏍️' ? <Text numberOfLines={2} className="text-sm text-gray-500">📝 {order.package_notes}</Text> : null}
          </View>

          <OrderMoney order={order} className="mt-3" />
          {isStore && order.item_price_lbp > 0 ? (
            <Text className="mt-3 font-bold text-danger">🛍️ {t('driver.payStore')}: {formatLbp(order.item_price_lbp, lang)}</Text>
          ) : null}
          {cashToCollect > 0 ? (
            <Text className="mt-1 font-bold text-navy">💵 {t('driver.collect')}: {formatLbp(cashToCollect, lang)}</Text>
          ) : null}

          <Row className="mt-6 gap-3">
            <Button title={t('driver.decline')} variant="outline" className="flex-1" onPress={() => onDecline(order.id, offer.id)} />
            <Button
              title={t('driver.accept')}
              className="flex-[2]"
              loading={accepting}
              onPress={async () => {
                setAccepting(true);
                try {
                  await onAccept(order.id);
                } finally {
                  setAccepting(false);
                }
              }}
            />
          </Row>
        </View>
      </View>
    </Modal>
  );
}
