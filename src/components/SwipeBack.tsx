import { router, usePathname } from 'expo-router';
import { I18nManager, Platform, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

/**
 * iPhone-style "swipe from the screen edge to go back" for layouts that use tabs.
 * Active on every inner screen, i.e. any path that is not one of `mains`.
 * Left edge (right edge in Arabic / RTL), 30 px wide, so it never fights with scrolling lists.
 */
export function SwipeBack({ mains, home }: { mains: string[]; home: string }) {
  const pathname = usePathname().replace(/\/$/, '') || home;
  const canSwipe = Platform.OS !== 'web' && !mains.includes(pathname);
  const rtl = I18nManager.isRTL;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(home as never));
  const swipe = Gesture.Pan()
    .runOnJS(true)
    .enabled(canSwipe)
    .activeOffsetX(rtl ? -12 : 12)
    .failOffsetY([-18, 18])
    .onEnd((e) => {
      if (rtl ? e.translationX < -60 || e.velocityX < -500 : e.translationX > 60 || e.velocityX > 500) goBack();
    });
  if (!canSwipe) return null;
  return (
    <GestureDetector gesture={swipe}>
      <View style={{ position: 'absolute', top: 0, bottom: 0, width: 30, zIndex: 50, ...(rtl ? { right: 0 } : { left: 0 }) }} />
    </GestureDetector>
  );
}
