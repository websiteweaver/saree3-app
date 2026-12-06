import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, Text, View } from 'react-native';
import { Card, Row } from '@/components/ui';
import type { PickedMedia } from '@/lib/uploads';
import { useI18n } from '@/providers/LanguageProvider';

const MAX_SECONDS = 30;

/** Optional extras for the driver: a photo of the entrance and a short voice note. Uploaded when the order is placed. */
export function DeliveryHints({
  photo, voice, onPhoto, onVoice,
}: {
  photo: PickedMedia | null;
  voice: PickedMedia | null;
  onPhoto: (m: PickedMedia | null) => void;
  onVoice: (m: PickedMedia | null) => void;
}) {
  const { t, textStart } = useI18n();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const pickPhoto = async (camera: boolean) => {
    setError('');
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return setError(t('hints.cameraDenied'));
      }
      const res = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5, exif: false })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5, exif: false });
      if (res.canceled || !res.assets?.[0]) return;
      const a = res.assets[0];
      const mimeType = a.mimeType ?? 'image/jpeg';
      onPhoto({ uri: a.uri, mimeType, ext: mimeType.split('/')[1] ?? 'jpg' });
    } catch {
      setError(t('hints.failed'));
    }
  };

  const stop = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (recorder.uri) onVoice({ uri: recorder.uri, mimeType: 'audio/mp4', ext: 'm4a' });
    } catch {
      setError(t('hints.failed'));
    }
    setRecording(false);
  };

  const start = async () => {
    setError('');
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) return setError(t('hints.micDenied'));
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
      timer.current = setTimeout(stop, MAX_SECONDS * 1000);
    } catch {
      setError(t('hints.failed'));
    }
  };

  return (
    <Card className="gap-3">
      <Text className={`text-base font-bold text-navy ${textStart}`}>{t('hints.title')}</Text>
      <Text className={`text-xs text-gray-500 ${textStart}`}>{t('hints.sub')}</Text>

      {photo ? (
        <Row className="items-center gap-3">
          <Image source={{ uri: photo.uri }} style={{ width: 72, height: 72, borderRadius: 12 }} resizeMode="cover" />
          <Text className="font-bold text-danger" onPress={() => onPhoto(null)}>✕ {t('hints.remove')}</Text>
        </Row>
      ) : (
        <Row className="flex-wrap gap-2">
          {Platform.OS !== 'web' ? (
            <Pressable onPress={() => pickPhoto(true)} className="rounded-full border border-navy/15 bg-white px-4 py-2" accessibilityRole="button">
              <Text className="font-bold text-navy">📷 {t('hints.camera')}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => pickPhoto(false)} className="rounded-full border border-navy/15 bg-white px-4 py-2" accessibilityRole="button">
            <Text className="font-bold text-navy">🖼️ {t('hints.gallery')}</Text>
          </Pressable>
        </Row>
      )}

      {Platform.OS !== 'web' ? (
        voice ? (
          <Row className="items-center gap-3">
            <Text className="font-bold text-success">🎙️ {t('hints.voiceSaved')}</Text>
            <Text className="font-bold text-danger" onPress={() => onVoice(null)}>✕ {t('hints.remove')}</Text>
          </Row>
        ) : (
          <Pressable onPress={recording ? stop : start} className={`self-start rounded-full px-4 py-2 ${recording ? 'bg-danger' : 'border border-navy/15 bg-white'}`} accessibilityRole="button">
            <Text className={`font-bold ${recording ? 'text-white' : 'text-navy'}`}>{recording ? `⏹ ${t('hints.stop')}` : `🎙️ ${t('hints.record')}`}</Text>
          </Pressable>
        )
      ) : null}
      {error ? <Text className="text-xs font-bold text-danger">{error}</Text> : null}
    </Card>
  );
}
