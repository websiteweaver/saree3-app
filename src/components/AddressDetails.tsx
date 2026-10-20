import { Text, View } from 'react-native';
import { Card, Field, Row } from '@/components/ui';
import type { AddressParts } from '@/lib/addresses';
import { useI18n } from '@/providers/LanguageProvider';

export type AddressRequired = { street?: boolean; building?: boolean; floor?: boolean };

/** Which required parts are still empty. */
export function missingParts(p: AddressParts, req: AddressRequired) {
  return {
    street: !!req.street && !p.street.trim(),
    building: !!req.building && !p.building.trim(),
    floor: !!req.floor && !p.floor.trim(),
  };
}

/**
 * Street, building, floor, flat and a landmark for one end of the trip. The pin
 * gets the captain to the street; this gets him to the right door.
 */
export function AddressDetails({
  title,
  dot,
  value,
  onChange,
  required,
  showErrors,
  savedHint,
}: {
  title: string;
  dot: 'pickup' | 'dropoff';
  value: AddressParts;
  onChange: (next: AddressParts) => void;
  required: AddressRequired;
  showErrors: boolean;
  /** Shown when the details were filled from one of the customer's places. */
  savedHint?: string | null;
}) {
  const { t, textStart } = useI18n();
  const set = (k: keyof AddressParts) => (v: string) => onChange({ ...value, [k]: v });
  const miss = missingParts(value, required);
  const label = (text: string, on?: boolean) => (on ? `${text} *` : text);
  const err = (on: boolean) =>
    showErrors && on ? <Text className="-mt-2 mb-2 text-xs font-bold text-danger">{t('client.required')}</Text> : null;

  return (
    <Card>
      <Row className="mb-1 gap-2">
        <View className={`h-3 w-3 rounded-full ${dot === 'pickup' ? 'bg-brand' : 'bg-navy'}`} />
        <Text className="flex-1 text-base font-bold text-navy">{title}</Text>
      </Row>
      <Text className={`mb-3 text-xs text-gray-500 ${textStart}`}>{savedHint || t('client.addressHint')}</Text>

      <Field label={label(t('addresses.street'), required.street)} value={value.street} onChangeText={set('street')} placeholder={t('client.streetPlaceholder')} />
      {err(miss.street)}
      <Row className="gap-2">
        <View className="flex-[2]">
          <Field label={label(t('addresses.building'), required.building)} value={value.building} onChangeText={set('building')} placeholder={t('client.buildingPlaceholder')} />
        </View>
        <View className="flex-1">
          <Field label={label(t('addresses.floor'), required.floor)} value={value.floor} onChangeText={set('floor')} keyboardType="default" placeholder="3" />
        </View>
        <View className="flex-1">
          <Field label={t('addresses.apartment')} value={value.apartment} onChangeText={set('apartment')} placeholder="5" />
        </View>
      </Row>
      {err(miss.building || miss.floor)}
      <Field label={t('addresses.landmark')} value={value.landmark} onChangeText={set('landmark')} placeholder={t('addresses.landmarkPlaceholder')} />
    </Card>
  );
}
