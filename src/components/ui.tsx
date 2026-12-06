import { ActivityIndicator, Platform, Pressable, Text, TextInput, View, type TextInputProps, Image } from 'react-native';
import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@/providers/LanguageProvider';
import { useAppearance } from '@/providers/AppearanceProvider';

/**
 * Height of Android's on-screen buttons / gesture bar. Android draws the app
 * behind it (edge-to-edge), so anything pinned to the bottom must sit above it.
 * iOS returns 0: those screens keep their normal iPhone layout.
 */
export function useAndroidBottomInset() {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'android' ? insets.bottom : 0;
}

type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'navy' | 'outline' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  className?: string;
};

const variants = {
  primary: 'bg-brand active:bg-brand-dark',
  navy: 'bg-navy active:bg-navy-deep',
  outline: 'border-2 border-navy bg-white',
  ghost: 'bg-transparent',
  danger: 'bg-danger',
};

// The brand yellow is a light colour: white on it is unreadable (1.6:1),
// deep blue on it is 7.8:1. Only the dark surfaces carry white text.
const textVariants = {
  primary: 'text-navy-deep',
  navy: 'text-white',
  outline: 'text-navy',
  ghost: 'text-navy',
  danger: 'text-white',
};

export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, className = '' }: ButtonProps) {
  const { row } = useI18n();
  const { colors } = useAppearance();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      className={`${row} h-14 items-center justify-center gap-2 rounded-2xl px-5 ${variants[variant]} ${
        disabled ? 'opacity-40' : ''
      } ${className}`}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'navy' || variant === 'danger' ? '#fff' : variant === 'primary' ? '#161616' : colors.text} />
      ) : (
        <>
          {icon}
          <Text className={`text-base font-bold ${textVariants[variant]}`}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  // A background passed in replaces the white default (both together let white win, hiding white text).
  const bg = /(^|\s)bg-/.test(className) ? '' : 'bg-white ';
  return <View className={`rounded-3xl ${bg}p-4 shadow-sm ${className}`}>{children}</View>;
}

export function Label({ children }: { children: ReactNode }) {
  const { textStart } = useI18n();
  return <Text className={`mb-1.5 text-sm font-semibold text-navy-soft ${textStart}`}>{children}</Text>;
}

export function Field({ label, className = '', ...props }: TextInputProps & { label?: string; className?: string }) {
  const { textStart } = useI18n();
  return (
    <View className={`mb-3 ${className}`}>
      {label ? <Label>{label}</Label> : null}
      <TextInput
        placeholderTextColor="#8A8A8A"
        className={`min-h-12 rounded-2xl border border-navy/10 bg-cream px-4 py-3 text-base text-navy ${textStart}`}
        {...props}
      />
    </View>
  );
}

export function Row({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { row } = useI18n();
  return <View className={`${row} items-center ${className}`}>{children}</View>;
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      className={`rounded-full px-4 py-2 ${active ? 'bg-navy' : 'border border-navy/15 bg-white'}`}
    >
      <Text className={`text-sm font-semibold ${active ? 'text-white' : 'text-navy'}`}>{label}</Text>
    </Pressable>
  );
}

export function StatusPill({ label, tone = 'navy' }: { label: string; tone?: 'navy' | 'brand' | 'success' | 'danger' | 'muted' }) {
  const tones = {
    navy: 'bg-navy/10 text-navy',
    brand: 'bg-brand-light text-navy',
    success: 'bg-success/10 text-success',
    danger: 'bg-danger/10 text-danger',
    muted: 'bg-gray-100 text-gray-500',
  };
  return (
    <View className={`self-start rounded-full px-3 py-1 ${tones[tone].split(' ')[0]}`}>
      <Text className={`text-xs font-bold ${tones[tone].split(' ')[1]}`}>{label}</Text>
    </View>
  );
}

const LOGO = require('../../assets/logo.png');
const LOGO_RATIO = 1200 / 318;

/**
 * The SAREE3 logo (silver wordmark, orange "3", scooter and «عندك عالسريع»).
 * The artwork is made for a dark ground, so on light screens it sits on a
 * small black plate instead of fading into the background.
 */
export function Wordmark({ light = false, size = 'md' }: { light?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const width = { sm: 150, md: 220, lg: 300 }[size];
  const img = (
    <Image
      source={LOGO}
      style={{ width, height: width / LOGO_RATIO }}
      resizeMode="contain"
      accessibilityLabel="SAREE3 · عندك عالسريع"
    />
  );
  if (light) return <View className="items-center">{img}</View>;
  return <View className="items-center self-center rounded-2xl bg-navy-deep px-5 py-4">{img}</View>;
}
