import { Pressable, Text, View } from 'react-native';
import { useAndroidBottomInset } from '@/components/ui';
import { openWhatsApp } from '@/lib/deeplinks';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';

/** Round WhatsApp button, always reachable when an order is late. */
export function SupportFab({
  bottom = 24,
  context,
  inline = false,
  aboveNavBar = false,
}: {
  bottom?: number;
  context?: string;
  inline?: boolean;
  /** Screens without a tab bar: lift the button above Android's system buttons. */
  aboveNavBar?: boolean;
}) {
  const { t, isRTL } = useI18n();
  const { settings } = useAuth();
  const navBar = useAndroidBottomInset();
  const lift = bottom + (aboveNavBar ? navBar : 0);
  return (
    <View pointerEvents="box-none" style={inline ? undefined : { position: 'absolute', bottom: lift, [isRTL ? 'left' : 'right']: 16 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.support')}
        onPress={() => openWhatsApp(settings?.support_whatsapp ?? '96176358880', context ? `SAREE3 · ${context}` : 'SAREE3')}
        style={{ backgroundColor: '#25D366', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}
        className="h-14 w-14 items-center justify-center rounded-full"
      >
        <Text className="text-2xl">💬</Text>
      </Pressable>
    </View>
  );
}
