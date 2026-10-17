import { Pressable, Text, View } from 'react-native';
import { useI18n } from '@/providers/LanguageProvider';
import type { PaymentMethod } from '@/types/db';
import { Field } from './ui';

/** Simple text badges (not official logos) so each method is recognisable at a glance. */
export function PaymentBadge({ method, size = 'md' }: { method: PaymentMethod; size?: 'sm' | 'md' }) {
  const styles = {
    CASH: { bg: '#1F9D55', fg: '#FFFFFF', label: 'COD 💵' },
    WHISH: { bg: '#E11D48', fg: '#FFFFFF', label: 'Whish' },
    OMT: { bg: '#FACC15', fg: '#161616', label: 'OMT' },
  }[method];
  return (
    <View style={{ backgroundColor: styles.bg }} className={`items-center justify-center rounded-lg ${size === 'sm' ? 'px-2 py-0.5' : 'px-3 py-1.5'}`}>
      <Text style={{ color: styles.fg }} className={`font-black ${size === 'sm' ? 'text-[11px]' : 'text-sm'}`}>
        {styles.label}
      </Text>
    </View>
  );
}

type Props = {
  value: PaymentMethod;
  onChange: (m: PaymentMethod) => void;
  businessNumber: string;
  payerPhone: string;
  onPayerPhone: (s: string) => void;
  showErrors?: boolean;
};

export function PaymentPicker(p: Props) {
  const { t, row } = useI18n();
  const wallet = p.value === 'WHISH' ? 'Whish Money' : 'OMT Pay';
  const payerMissing = p.value !== 'CASH' && p.payerPhone.replace(/\D/g, '').length < 7;

  return (
    <View className="gap-3">
      <View className={`${row} gap-2`}>
        {(['CASH', 'WHISH', 'OMT'] as PaymentMethod[]).map((m) => {
          const active = p.value === m;
          return (
            <Pressable
              key={m}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => p.onChange(m)}
              className={`flex-1 items-center gap-1.5 rounded-2xl border-2 px-2 py-3 ${active ? 'border-brand bg-brand-light' : 'border-transparent bg-cream'}`}
            >
              <PaymentBadge method={m} />
              <Text className="text-center text-xs font-bold text-navy">{t(`client.payments.${m}`)}</Text>
            </Pressable>
          );
        })}
      </View>

      {p.value !== 'CASH' ? (
        <View className="rounded-2xl bg-navy p-4">
          <Field
            label={`${t('client.payerPhone', { wallet })} *`}
            placeholder="70 123 456"
            keyboardType="phone-pad"
            value={p.payerPhone}
            onChangeText={p.onPayerPhone}
            className="mb-1"
          />
          {p.showErrors && payerMissing ? <Text className="mb-1 text-xs font-bold text-brand-light">{t('client.required')}</Text> : null}
          <Text className="text-xs leading-5 text-white/75">
            {t('client.payerPhoneHint', { wallet, business: p.businessNumber })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
