import { Text, View } from 'react-native';
import { useI18n } from '@/providers/LanguageProvider';
import { formatGoods, formatKm, formatLbp } from '@/lib/format';
import type { Currency } from '@/types/db';
import { Row } from './ui';

type Props = {
  itemAmount: number;
  itemCurrency: Currency;
  itemPriceLbp: number;
  deliveryFee: number;
  discount: number;
  discountReason?: string | null;
  tip?: number;
  total: number;
  distanceKm?: number | null;
  usdRate?: number;
  loading?: boolean;
  /** Urgent moto ride: fare only, no goods line. */
  ride?: boolean;
  /** Restaurant first-order offer: amount off the food (L.L) and its %. */
  foodDiscount?: number;
  foodDiscountPct?: number;
};

export function PriceBreakdown(p: Props) {
  const { t, lang } = useI18n();
  const line = (label: string, value: string, strong = false, tone = 'text-navy') => (
    <Row className="justify-between py-1">
      <Text className={`${strong ? 'text-base font-black' : 'text-sm'} ${tone}`}>{label}</Text>
      <Text className={`${strong ? 'text-lg font-black' : 'text-sm font-semibold'} ${tone}`}>{value}</Text>
    </Row>
  );
  const goods =
    p.itemCurrency === 'USD' && p.itemAmount > 0
      ? formatGoods(p.itemAmount, 'USD', lang)
      : formatLbp(p.itemPriceLbp, lang);

  return (
    <View className={`rounded-2xl bg-cream p-4 ${p.loading ? 'opacity-50' : ''}`}>
      <Text className="mb-2 text-sm font-bold text-navy-soft">{t('client.breakdown')}</Text>
      {line(p.ride ? t('ride.fare') : t('client.deliveryFee'), formatLbp(p.deliveryFee, lang))}
      {p.discount > 0
        ? line(
            p.discountReason === 'FIRST_ORDER_FREE' ? t('client.firstOrderFree') : p.discountReason === 'SECOND_ORDER_FREE' ? t('client.secondOrderFree') : p.discountReason === 'POINTS' ? t('points.discountLabel') : t('client.discount'),
            `− ${formatLbp(p.discount, lang)}`,
            false,
            'text-success',
          )
        : null}
      {p.ride ? null : line(t('client.itemPrice'), goods)}
      {!p.ride && p.foodDiscount && p.foodDiscount > 0
        ? line(t('offer.firstOrderLine', { pct: p.foodDiscountPct ?? 0 }), `− ${formatLbp(p.foodDiscount, lang)}`, false, 'text-success')
        : null}
      {p.tip ? line(t('client.rate.tip'), formatLbp(p.tip, lang)) : null}
      <View className="my-2 h-px bg-navy/10" />
      {line(t('client.total'), formatLbp(p.total, lang), true)}
      {p.distanceKm != null ? (
        <Text className="text-xs text-gray-500">{`${t('client.distance')}: ${formatKm(p.distanceKm, lang)}`}</Text>
      ) : null}
    </View>
  );
}
