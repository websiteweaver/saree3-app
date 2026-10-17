import { Text, View } from 'react-native';
import { formatGoods, formatLbp } from '@/lib/format';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';
import { PaymentBadge } from './PaymentPicker';

/** One-line money summary for any order card: [COD] $30 goods + 300,000 LBP fee · Whish 70 123 456 */
export function OrderMoney({ order, className = '' }: { order: Pick<Order, 'payment_method' | 'payer_wallet_phone' | 'item_price_amount' | 'item_currency' | 'delivery_fee_lbp' | 'discount_lbp'> & { service_type?: Order['service_type'] }; className?: string }) {
  const { t, lang, row } = useI18n();
  const fee = Math.max(Number(order.delivery_fee_lbp ?? 0) - Number(order.discount_lbp ?? 0), 0);
  return (
    <View className={`${row} flex-wrap items-center gap-2 ${className}`}>
      <PaymentBadge method={order.payment_method} size="sm" />
      <Text className="text-sm font-bold text-navy">
        {order.service_type === 'URGENT'
          ? t('ride.fareOnly', { fee: formatLbp(fee, lang) })
          : t('client.goodsPlusFee', {
              goods: formatGoods(Number(order.item_price_amount ?? 0), order.item_currency ?? 'LBP', lang),
              fee: formatLbp(fee, lang),
            })}
      </Text>
      {order.payment_method !== 'CASH' && order.payer_wallet_phone ? (
        <Text className="text-xs text-gray-500">📱 {order.payer_wallet_phone}</Text>
      ) : null}
    </View>
  );
}
