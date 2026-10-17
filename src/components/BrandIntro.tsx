import AsyncStorage from '@react-native-async-storage/async-storage';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

const SEEN = 'saree3.intro.seen.v3'; // v3: new black/orange intro, so everyone sees it once more
const INTRO = require('../../assets/intro-v2.mp4');
const POSTER = require('../../assets/intro-poster-v2.jpg');
/** If the video hasn't finished by then, get out of the way anyway. */
const HARD_STOP_MS = 6000;

type Phase = 'checking' | 'playing' | 'done';

/**
 * The SAREE3 opening: the logo animation, once, the first time this phone
 * opens the app. Every launch after that goes straight to the map — a courier
 * app is opened in a hurry, and nobody should wait six seconds to send a
 * parcel they have already sent fifty times.
 *
 * It is also its own safety net: if the flag can't be read, the video won't
 * load, or it simply never ends, the app appears anyway.
 */
export function BrandIntro({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<Phase>('checking');
  const finished = useRef(false);

  const player = useVideoPlayer(INTRO, (p) => {
    p.loop = false;
    p.muted = false; // the phone's own volume and silent switch still decide
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      let seen = true; // if storage is unreadable, skip the intro rather than repeat it
      try {
        seen = (await AsyncStorage.getItem(SEEN)) === '1';
      } catch {
        seen = false;
      }
      if (!alive) return;
      if (seen) {
        setPhase('done');
        return;
      }
      setPhase('playing');
      try {
        await AsyncStorage.setItem(SEEN, '1');
      } catch {
        // showing it twice is a small price; blocking the app is not
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const end = () => {
    if (finished.current) return;
    finished.current = true;
    try {
      player.pause();
    } catch {
      // the player may already be released
    }
    setPhase('done');
  };

  useEffect(() => {
    if (phase !== 'playing') return;
    try {
      player.play();
    } catch {
      end();
      return;
    }
    const stop = setTimeout(end, HARD_STOP_MS);
    const sub = player.addListener('playToEnd', end);
    const failed = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') end();
    });
    return () => {
      clearTimeout(stop);
      sub.remove();
      failed.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {phase === 'playing' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="SAREE3"
          onPress={end}
          style={[StyleSheet.absoluteFill, styles.stage]}
        >
          {/* The poster shows instantly, so the first frame is never a black gap. */}
          <Image source={POSTER} style={styles.video} resizeMode="contain" />
          <VideoView
            player={player}
            style={[StyleSheet.absoluteFill, styles.video]}
            contentFit="contain"
            nativeControls={false}
            fullscreenOptions={{ enable: false }}
            allowsPictureInPicture={false}
          />
          <View style={styles.skip} pointerEvents="none">
            <Text style={styles.skipText}>{Platform.OS === 'web' ? 'Click to skip' : 'Tap to skip'}</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The video's own background is this exact black, so the bars above and
  // below it are invisible.
  stage: { backgroundColor: '#050505', alignItems: 'center', justifyContent: 'center' },
  video: { width: '100%', height: '100%' },
  skip: { position: 'absolute', bottom: 34, alignSelf: 'center' },
  skipText: { color: 'rgba(255,255,255,0.55)', fontSize: 12, letterSpacing: 0.4 },
});
