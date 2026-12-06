import { useVideoPlayer, VideoView } from 'expo-video';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

const INTRO = require('../../assets/intro-v3.mp4');
const POSTER = require('../../assets/intro-poster-v3.jpg');
/** Safety net: if the video never reports that it ended, get out of the way anyway. */
const HARD_STOP_MS = 9000;
/** A phone that can't get the video ready this fast skips the intro instead of stuttering. */
const READY_TIMEOUT_MS = 2500;
/**
 * The home screens start building this long after the video starts, so the two don't fight for
 * the phone while the animation plays (that's what made it stutter on some Samsungs). The
 * video is 6 s long, so the app still has time to be ready underneath before it ends.
 */
const MOUNT_APP_AFTER_MS = 3200;

type Phase = 'playing' | 'done';

/**
 * False while the intro's first seconds play. The start screen (app/index) waits for it before
 * opening the heavy home screens, so the animation doesn't stutter. The navigator itself stays
 * mounted from the start, as Expo Router needs.
 */
const IntroGate = createContext(true);
export const useIntroGate = () => useContext(IntroGate);

/**
 * The SAREE3 opening: the logo animation, with its sound, every time the app
 * starts (not when it simply comes back from the background). A tap skips it.
 *
 * It is also its own safety net: if the video won't load, errors, or never
 * ends, the app appears anyway.
 */
// Website: once per browser tab. Opening a shared link or refreshing shouldn't cost 6 seconds each time.
const seenOnWeb = () => {
  if (Platform.OS !== 'web') return false;
  try {
    const seen = sessionStorage.getItem('saree3-intro') === '1';
    sessionStorage.setItem('saree3-intro', '1');
    return seen;
  } catch {
    return false;
  }
};

export function BrandIntro({ children }: { children: React.ReactNode }) {
  const [skip] = useState(seenOnWeb);
  const [phase, setPhase] = useState<Phase>(skip ? 'done' : 'playing');
  const [appMounted, setAppMounted] = useState(skip);
  const finished = useRef(skip);
  const started = useRef(false);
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
    setAppMounted(true);
    setPhase('done');
  };

  useEffect(() => {
    if (phase !== 'playing') return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // Start only once the video is decoded and ready: playing earlier makes the first second jerky.
    const begin = () => {
      if (started.current && round === 0) return;
      started.current = true;
      try {
        player.play();
      } catch {
        end();
        return;
      }
      timers.push(setTimeout(() => setAppMounted(true), MOUNT_APP_AFTER_MS));
    };
    if (player.status === 'readyToPlay' || round > 0) begin();
    timers.push(setTimeout(() => !started.current && end(), READY_TIMEOUT_MS));
    timers.push(setTimeout(end, HARD_STOP_MS));
    const sub = player.addListener('playToEnd', end);
    const status = player.addListener('statusChange', ({ status: st }) => {
      if (st === 'error') end();
      else if (st === 'readyToPlay') begin();
    });
    return () => {
      timers.forEach(clearTimeout);
      sub.remove();
      status.remove();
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
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <IntroGate.Provider value={appMounted}>{children}</IntroGate.Provider>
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
            // Android: a SurfaceView hands the frames straight to the screen (smoothest playback).
            surfaceType="surfaceView"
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
