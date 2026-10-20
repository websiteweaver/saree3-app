import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

const INTRO = require('../../assets/intro-v3.mp4');
const POSTER = require('../../assets/intro-poster-v3.jpg');
/** Safety net: if the video never reports that it ended, get out of the way anyway. */
const HARD_STOP_MS = 9000;

type Phase = 'playing' | 'done';

/**
 * The SAREE3 opening: the logo animation, with its sound, every time the app
 * starts (not when it simply comes back from the background). A tap skips it.
 *
 * It is also its own safety net: if the video won't load, errors, or never
 * ends, the app appears anyway.
 */
export function BrandIntro({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<Phase>('playing');
  const finished = useRef(false);
  // Browsers start videos muted; on the website the first click turns the sound on and replays it.
  const [soundOn, setSoundOn] = useState(Platform.OS !== 'web');
  const [round, setRound] = useState(0);

  const player = useVideoPlayer(INTRO, (p) => {
    p.loop = false;
    // Sound on in the app. Browsers refuse to autoplay sound, so the website version starts muted.
    p.muted = Platform.OS === 'web';
    p.volume = 1;
  });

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
  }, [phase, round]);

  const onTap = () => {
    if (soundOn) return end();
    try {
      player.muted = false;
      player.currentTime = 0;
      setSoundOn(true);
      setRound((r) => r + 1); // restart the timers for the replay
    } catch {
      end();
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {children}
      {phase === 'playing' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="SAREE3"
          onPress={onTap}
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
            <Text style={styles.skipText}>{!soundOn ? '🔊 Click for sound' : Platform.OS === 'web' ? 'Click to skip' : 'Tap to skip'}</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The video's own background is this exact black, so the bars above and
  // below it are invisible.
  stage: { backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
  video: { width: '100%', height: '100%' },
  skip: { position: 'absolute', bottom: 34, alignSelf: 'center' },
  skipText: { color: 'rgba(255,255,255,0.55)', fontSize: 12, letterSpacing: 0.4 },
});
