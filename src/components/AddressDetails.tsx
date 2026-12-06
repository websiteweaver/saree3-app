import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LocateButton } from '@/components/AreaPicker';
import { Card, Field, Row } from '@/components/ui';
import type { AddressParts } from '@/lib/addresses';
import type { LatLng } from '@/lib/geo';
import { useI18n } from '@/providers/LanguageProvider';

/** A delivery area the customer picks from a list (nobody has to type a street). */
export type AreaOption = {
  id: string;
  name_en: string;
  name_ar: string;
  region: string;
  center_lat: number | string;
  center_lng: number | string;
};

export type AddressRequired = { street?: boolean; building?: boolean; floor?: boolean; landmark?: boolean };

/** Which required parts are still empty. */
export function missingParts(p: AddressParts, req: AddressRequired) {
  return {
    street: !!req.street && !p.street.trim(),
    building: !!req.building && !p.building.trim(),
    floor: !!req.floor && !p.floor.trim(),
    landmark: !!req.landmark && !p.landmark.trim(),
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
  areas,
  onArea,
  chosen = true,
  noBuilding = false,
  onNoBuilding,
}: {
  title: string;
  dot: 'pickup' | 'dropoff';
  value: AddressParts;
  onChange: (next: AddressParts) => void;
  required: AddressRequired;
  showErrors: boolean;
  /** Shown when the details were filled from one of the customer's places. */
  savedHint?: string | null;
  /** The areas we deliver to: the customer picks one from a list instead of typing a street. */
  areas?: AreaOption[];
  onArea?: (a: AreaOption, pin?: LatLng) => void;
  /** A place with no building or floor (museum, park, school…): only the area, plus a note for the driver. */
  noBuilding?: boolean;
  onNoBuilding?: (on: boolean) => void;
  /** Whether the area was picked from the list (or came from a saved place). */
  chosen?: boolean;
}) {
  const { t, lang, textStart } = useI18n();
  const [pickerOpen, setPickerOpen] = useState(false);
  const areaName = (z: AreaOption) => (lang === 'ar' ? z.name_ar : z.name_en);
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

      {areas && onArea ? (
        <View className="mb-3">
          <Text className={`mb-1 text-sm font-bold text-navy ${textStart}`}>{label(t('addresses.pickArea'), required.street)}</Text>
          <LocateButton areas={areas} onFound={(z, pin) => { setPickerOpen(false); onChange({ ...value, street: areaName(z) }); onArea(z, pin); }} />
          <Pressable
            onPress={() => setPickerOpen((o) => !o)}
            className="rounded-xl border border-navy/15 bg-white px-3 py-3"
            accessibilityRole="button"
          >
            <Text className={`${value.street.trim() ? 'font-bold text-navy' : 'text-gray-400'} ${textStart}`}>
              {value.street.trim() || t('addresses.pickArea')}
            </Text>
          </Pressable>
          {pickerOpen ? (
            <View className="mt-2 rounded-xl border border-navy/10 bg-white p-2">
              {(['BEIRUT', 'GREATER_BEIRUT'] as const).map((g) => {
                const list = areas.filter((z) => z.region === g);
                if (!list.length) return null;
                return (
                  <View key={g} className="mb-2">
                    <Text className={`px-1 pb-1 text-xs font-bold text-gray-500 ${textStart}`}>{t(g === 'BEIRUT' ? 'client.areaBeirut' : 'client.areaGreater')}</Text>
                    <Row className="flex-wrap gap-2">
                      {list.map((z) => {
                        const on = value.street === areaName(z);
                        return (
                          <Pressable
                            key={z.id}
                            onPress={() => { setPickerOpen(false); onChange({ ...value, street: areaName(z) }); onArea(z); }}
                            className={`rounded-full border px-3 py-2 ${on ? 'border-brand bg-brand' : 'border-navy/15 bg-white'}`}
                            accessibilityRole="button"
                          >
                            <Text className={`text-sm font-bold ${on ? 'text-white' : 'text-navy'}`}>{areaName(z)}</Text>
                          </Pressable>
                        );
                      })}
                    </Row>
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : (
        <Field
          label={label(t('addresses.street'), required.street)}
          value={value.street}
          onChangeText={(v) => onChange({ ...value, street: v })}
          placeholder={t('client.streetPlaceholder')}
          autoCorrect={false}
        />
      )}
      {areas && showErrors && !miss.street && !chosen ? (
        <Text className="-mt-2 mb-2 text-xs font-bold text-danger">{t('client.pickFromList')}</Text>
      ) : null}
      {err(miss.street)}
      {onNoBuilding ? (
        <Pressable
          onPress={() => onNoBuilding(!noBuilding)}
          className={`mb-3 rounded-xl border px-3 py-2.5 ${noBuilding ? 'border-brand bg-brand-light' : 'border-navy/15 bg-white'}`}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: noBuilding }}
        >
          <Text className={`font-bold text-navy ${textStart}`}>{noBuilding ? '✅' : '⬜'} {t('client.noBuilding')}</Text>
          {noBuilding ? <Text className={`mt-1 text-xs text-gray-500 ${textStart}`}>{t('client.noBuildingHint')}</Text> : null}
        </Pressable>
      ) : null}
      {noBuilding ? null : (
        <>
      <Row className="gap-2">
        <View className="flex-[2]">
          <Field label={label(t('addresses.building'), required.building)} value={value.building} onChangeText={set('building')} placeholder={t('client.buildingPlaceholder')} />
        </View>
        <View className="flex-1">
          <Field label={label(t('addresses.floor'), required.floor)} value={value.floor} onChangeText={set('floor')} keyboardType="default" />
        </View>
        <View className="flex-1">
          <Field label={t('addresses.apartment')} value={value.apartment} onChangeText={set('apartment')} />
        </View>
      </Row>
      {/* Say which one is empty: a grey example number in the floor box once looked filled in. */}
      {showErrors && (miss.building || miss.floor) ? (
        <Text className="-mt-2 mb-2 text-xs font-bold text-danger">
          {[miss.building ? t('addresses.building') : '', miss.floor ? t('addresses.floor') : ''].filter(Boolean).join(' + ')}: {t('client.required')}
        </Text>
      ) : null}
        </>
      )}
      <Field
        label={noBuilding ? `${t('client.noBuildingNote')} *` : t('addresses.landmark')}
        value={value.landmark}
        onChangeText={set('landmark')}
        placeholder={t(noBuilding ? 'client.noBuildingNotePlaceholder' : 'addresses.landmarkPlaceholder')}
        multiline={noBuilding}
      />
      {err(miss.landmark)}
    </Card>
  );
}
