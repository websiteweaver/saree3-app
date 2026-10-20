import { createAudioPlayer, type AudioPlayer, setAudioModeAsync } from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Chip, Row } from '@/components/ui';
import { askAssistant, runAssistantAction, type AssistantAction } from '@/lib/assistant';
import { openWhatsApp } from '@/lib/deeplinks';
import type { LatLng } from '@/lib/geo';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';

const ASSISTANT_LINK = 'saree3://client/assistant';

/**
 * "Talk to SAREE3": tap the mic, say what you need, the app fills in the order.
 *
 * Listening uses the phone's own speech recognition (Google on Android, Apple
 * on iPhone, the browser on the web): free, fast, and it understands Lebanese
 * Arabic. Only the spoken *reply* needs the paid voice service, and that stays
 * behind the admin switch app_settings.assistant_voice.
 */
export default function Assistant() {
  const { t, lang, list } = useI18n();
  const { settings } = useAuth();
  const params = useLocalSearchParams<{ listen?: string }>();
  const [listening, setListening] = useState(false);
  const [canListen, setCanListen] = useState(true);
  const heard = useRef('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [answer, setAnswer] = useState('');
  const [action, setAction] = useState<AssistantAction | null>(null);
  const [typed, setTyped] = useState('');
  const [speakBack, setSpeakBack] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const here = useRef<LatLng | null>(null);
  // Spoken replies come from the server as a short MP3 (the phone's own Arabic voice sounds robotic).
  const voice = useRef<AudioPlayer | null>(null);
  const stopVoice = useCallback(() => {
    try {
      voice.current?.pause();
      voice.current?.remove();
    } catch {}
    voice.current = null;
  }, []);
  const playVoice = useCallback(
    async (url: string) => {
      stopVoice();
      try {
        // Leave recording mode first, or Android plays it quietly through the earpiece.
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        const p = createAudioPlayer({ uri: url });
        voice.current = p;
        p.play();
      } catch (e) {
        console.warn('assistant voice', e);
      }
    },
    [stopVoice],
  );
  const examples = list<string>('assistant.examples');
  // Spoken replies need OpenAI; admins switch them on in app_settings.assistant_voice.
  const voiceOn = !!settings?.assistant_voice;
  const support = () => openWhatsApp(settings?.support_whatsapp ?? '96176358880', 'SAREE3');

  useEffect(() => {
    try {
      setCanListen(ExpoSpeechRecognitionModule.isRecognitionAvailable());
    } catch {
      setCanListen(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const p = await Location.getForegroundPermissionsAsync();
      if (!p.granted) return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      here.current = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
    })();
    return () => {
      stopVoice();
    };
  }, [t]);

  const send = useCallback(
    async (payload: { text?: string }) => {
      setBusy(true);
      setError(null);
      setAction(null);
      setAnswer('');
      const out = await askAssistant({ ...payload, language: lang === 'en' ? 'en' : 'ar', here: here.current, speak: voiceOn && speakBack });
      setBusy(false);
      if (out.error || (!out.reply && !out.transcript)) {
        setError(t(out.error === 'TRANSCRIPTION_FAILED' ? 'assistant.failed' : 'assistant.offline'));
        return;
      }
      if (out.transcript) setSaid(out.transcript);
      setAnswer(out.reply ?? '');
      setAction(out.action ?? null);
      if (speakBack && out.audio_url) playVoice(out.audio_url);
      if (out.action) setTimeout(() => runAssistantAction(out.action as AssistantAction, support), 900);
    },
    [lang, speakBack, voiceOn, t, support, playVoice],
  );

  // Live words while speaking; the final words go straight to the assistant.
  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    const text = heard.current.trim();
    heard.current = '';
    if (text) send({ text });
  });
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript ?? '';
    heard.current = text;
    setSaid(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    heard.current = '';
    if (e.error === 'aborted') return;
    setError(t(e.error === 'not-allowed' ? 'assistant.micDenied' : 'assistant.failed'));
  });

  const toggleRecording = useCallback(async () => {
    if (busy) return;
    if (listening) {
      ExpoSpeechRecognitionModule.stop(); // the final words arrive, then 'end' sends them
      return;
    }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      setError(t('assistant.micDenied'));
      return;
    }
    stopVoice();
    setError(null);
    setSaid('');
    setAnswer('');
    setAction(null);
    heard.current = '';
    ExpoSpeechRecognitionModule.start({
      lang: lang === 'en' ? 'en-US' : 'ar-LB',
      interimResults: true,
      continuous: false,
      maxAlternatives: 1,
      // Place names the recognizer should expect.
      contextualStrings: ['سريع', 'Saree3', 'الحمرا', 'الأشرفية', 'جونيه', 'بدارو', 'فردان', 'الضاحية', 'الحازمية', 'صيدا'],
      androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2500 },
    });
  }, [busy, listening, lang, stopVoice, t]);

  // Opened by a voice shortcut ("Hey Siri, talk to Saree3") → start listening.
  useEffect(() => {
    if (params.listen === '1' && canListen && !listening) toggleRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.listen, canListen]);

  const sendTyped = () => {
    const text = typed.trim();
    if (!text) return;
    setSaid(text);
    setTyped('');
    send({ text });
  };

  const status = busy ? t('assistant.thinking') : listening ? t('assistant.listening') : t('assistant.tapToTalk');

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="gap-4 p-5" keyboardShouldPersistTaps="handled">
        <View>
          <Text className="text-2xl font-bold text-navy">{t('assistant.title')}</Text>
          <Text className="text-gray-500">{t('assistant.subtitle')}</Text>
        </View>

        {!canListen ? (
          <Card className="bg-brand-light">
            <Text className="text-center font-bold text-navy">🎤 {t('assistant.voiceUnavailable')}</Text>
          </Card>
        ) : null}

        {canListen ? (
        <View className="items-center gap-3 py-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={status}
            onPress={toggleRecording}
            disabled={busy}
            style={{ shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 }}
            className={`h-32 w-32 items-center justify-center rounded-full ${listening ? 'bg-brand' : busy ? 'bg-gray-400' : 'bg-navy'}`}
          >
            <Text className="text-5xl">{listening ? '⏹️' : '🎤'}</Text>
          </Pressable>
          <Text className="font-bold text-navy">{status}</Text>
          {voiceOn ? (
            <Chip label={speakBack ? t('assistant.speakOn') : t('assistant.speakOff')} active={speakBack} onPress={() => { stopVoice(); setSpeakBack(!speakBack); }} />
          ) : null}
        </View>
        ) : null}

        {error ? (
          <Card className="border border-red-200 bg-red-50">
            <Text className="text-red-700">{error}</Text>
          </Card>
        ) : null}

        {said ? (
          <Card>
            <Text className="mb-1 text-xs font-bold uppercase text-gray-400">{t('assistant.youSaid')}</Text>
            <Text className="text-navy">{said}</Text>
          </Card>
        ) : null}

        {answer ? (
          <Card className="bg-navy">
            <Text className="text-base text-white">{answer}</Text>
            {action ? (
              <Row className="mt-3 gap-2">
                <Button title={t('common.continue')} onPress={() => runAssistantAction(action, support)} className="flex-1" />
              </Row>
            ) : null}
          </Card>
        ) : null}

        {!said && !answer ? (
          <View className="gap-2">
            {examples.map((e) => (
              <Pressable key={e} onPress={() => { setSaid(e); send({ text: e }); }} className="rounded-2xl bg-white px-4 py-3">
                <Text className="text-navy">“{e}”</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Card>
          <Text className="mb-2 font-bold text-navy">{t('assistant.typeInstead')}</Text>
          <Row className="gap-2">
            <TextInput
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={sendTyped}
              returnKeyType="send"
              placeholder={t('search.placeholder')}
              className="h-12 flex-1 rounded-xl border border-gray-200 bg-white px-3 text-navy"
            />
            <Button title={t('assistant.send')} onPress={sendTyped} loading={busy} className="h-12 px-5" />
          </Row>
        </Card>

        <Card>
          <Text className="mb-1 font-bold text-navy">{t('assistant.shortcuts.title')}</Text>
          <Text className="text-gray-600">{t('assistant.shortcuts.body')}</Text>
          <Text className="mt-2 text-sm text-gray-500">{Platform.OS === 'android' ? t('assistant.shortcuts.android') : t('assistant.shortcuts.ios')}</Text>
          <Row className="mt-3 items-center gap-2">
            <Text selectable className="flex-1 font-mono text-xs text-navy">{ASSISTANT_LINK}</Text>
            <Button title={t('assistant.shortcuts.copy')} variant="ghost" className="h-10" onPress={() => Clipboard.setStringAsync(ASSISTANT_LINK)} />
          </Row>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
