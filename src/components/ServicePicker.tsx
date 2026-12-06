import { Pressable, Text, View } from 'react-native';
import { useI18n } from '@/providers/LanguageProvider';
import type { ServiceType } from '@/types/db';

const ICONS: Record<ServiceType, string> = { PICKUP_DROPOFF: '📦', STORE_ORDER: '🛍️', URGENT: '🏍️' };

export function ServicePicker({ value, onChange }: { value: ServiceType; onChange: (s: ServiceType) => void }) {
  const { t, row } = useI18n();
  return (
    <View className={`${row} gap-2`}>
      {(Object.keys(ICONS) as ServiceType[]).filter((s) => s !== 'URGENT').map((s) => {
        const active = s === value;
        return (
          <Pressable
            key={s}
            onPress={() => onChange(s)}
            className={`flex-1 items-center rounded-2xl px-2 py-3 ${active ? 'bg-navy' : 'bg-white'}`}
          >
            <Text className="text-2xl">{ICONS[s]}</Text>
            <Text numberOfLines={2} className={`mt-1 text-center text-xs font-bold ${active ? 'text-white' : 'text-navy'}`}>
              {t(`services.${s}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
