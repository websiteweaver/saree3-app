import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useI18n } from '@/providers/LanguageProvider';

const KNOB = 56;

type Props = {
  label: string;
  onConfirm: () => Promise<void> | void;
  disabled?: boolean;
  tone?: 'brand' | 'navy' | 'success';
};

/**
 * Driver status slider (Accept → Arrived → Picked up → Complete).
 * Direction-aware: slides right in English, left in Arabic.
 */
export function SlideToConfirm({ label, onConfirm, disabled, tone = 'brand' }: Props) {
  const { isRTL } = useI18n();
  const [width, setWidth] = useState(0);
  const [busy, setBusy] = useState(false);
  const x = useSharedValue(0);
  const max = Math.max(width - KNOB - 8, 1);
  const sign = isRTL ? -1 : 1;

  useEffect(() => {
    x.value = withTiming(0);
  }, [label, x]);

  const finish = async () => {
    setBusy(true);
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      x.value = withSpring(0);
    }
  };

  const pan = Gesture.Pan()
    .enabled(!disabled && !busy)
    .onChange((e) => {
      x.value = Math.min(Math.max(x.value + e.changeX * sign, 0), max);
    })
    .onEnd(() => {
      if (x.value > max * 0.85) {
        x.value = withTiming(max);
        scheduleOnRN(finish);
      } else {
        x.value = withSpring(0);
      }
    });

  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * sign }] }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, max * 0.6], [1, 0]) }));

  const bg = { brand: 'bg-brand', navy: 'bg-navy', success: 'bg-success' }[tone];
  // Yellow is light — its label is deep blue, the dark tones keep white.
  const fg = tone === 'brand' ? 'text-navy-deep' : 'text-white';

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      className={`h-16 justify-center overflow-hidden rounded-full ${bg} ${disabled ? 'opacity-40' : ''}`}
    >
      <Animated.View style={labelStyle} className="absolute inset-0 items-center justify-center">
        <Text className={`text-base font-bold ${fg}`}>{label}  {isRTL ? '«' : '»'}</Text>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[knobStyle, { width: KNOB, height: KNOB }, isRTL ? { right: 4 } : { left: 4 }]}
          className="absolute items-center justify-center rounded-full bg-white"
        >
          {busy ? <ActivityIndicator color="#161616" /> : <Text className="text-2xl text-navy">{isRTL ? '←' : '→'}</Text>}
        </Animated.View>
      </GestureDetector>
      {/* Accessibility / web fallback: tap to confirm */}
      {Platform.OS === 'web' ? (
        <Pressable onPress={finish} disabled={disabled || busy} className="absolute inset-0" accessibilityLabel={label} />
      ) : null}
    </View>
  );
}
