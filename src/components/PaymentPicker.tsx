import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { prettyPhone } from '@/lib/phone';
import { useI18n } from '@/providers/LanguageProvider';
import type { PaymentMethod } from '@/types/db';
import { PhoneField } from './PhoneField';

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
  /** Gifts: the sender pays now, so there is no cash on delivery. */
  noCash?: boolean;
  /** The payer is outside Lebanon: explain how to pay SAREE3's Whish/OMT from there. */
  abroad?: boolean;
};

export function PaymentPicker(p: Props) {
  const { t, row } = useI18n();
  const wallet = p.value === 'WHISH' ? 'Whish Money' : 'OMT Pay';
  const payerMissing = p.value !== 'CASH' && p.payerPhone.replace(/\D/g, '').length < 7;
  // The number comes from the account (or the last payment), so normally nothing is typed.
  // The field only opens when someone else pays, or when there's no number yet.
  const [editing, setEditing] = useState(false);
  const showField = editing || payerMissing;

  return (
    <View className="gap-3">
      <View className={`${row} gap-2`}>
        {((p.noCash ? ['WHISH', 'OMT'] : ['CASH', 'WHISH', 'OMT']) as PaymentMethod[]).map((m) => {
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
          {showField ? (
            <>
              <PhoneField
                label={`${t('client.payerPhone', { wallet })} *`}
                value={p.payerPhone}
                onChange={p.onPayerPhone}
                defaultCountry="device"
                className="mb-1"
                dark
              />
              {p.showErrors && payerMissing ? <Text className="mb-1 text-xs font-bold text-brand-light">{t('client.required')}</Text> : null}
              <Text className="mb-1 text-xs font-bold text-white">{t('client.payerPhoneOther', { wallet })}</Text>
            </>
          ) : (
            <View className="mb-2">
              <Text className="text-xs font-bold text-white/70">{t('client.payerPhone', { wallet })}</Text>
              <Text style={{ writingDirection: 'ltr' }} className="mt-0.5 text-lg font-black text-white">{prettyPhone(p.payerPhone)}</Text>
              <Pressable onPress={() => setEditing(true)} accessibilityRole="button" hitSlop={8} className="mt-1 self-start">
                <Text className="text-xs font-bold text-brand underline">{t('client.payerChange')}</Text>
              </Pressable>
            </View>
          )}
          <Text className="text-xs leading-5 text-white/75">
            {t('client.payerPhoneHint', { wallet, business: p.businessNumber })}
            {p.abroad ? `\n🌍 ${t(p.value === 'OMT' ? 'gift.abroadOmt' : 'gift.abroadWhish', { business: p.businessNumber })}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
