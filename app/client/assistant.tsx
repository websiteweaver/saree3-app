import { AudioModule, createAudioPlayer, RecordingPresets, type AudioPlayer, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Chip, Row } from '@/components/ui';
import { askAssistant, runAssistantAction, type AssistantAction } from '@/lib/assistant';
import { openWhatsApp } from '@/lib/deeplinks';
import type { LatLng } from '@/lib/geo';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import { SignInGate } from '@/components/SignInGate';

const ASSISTANT_LINK = 'saree3://client/assistant';

/**
 * "Talk to SAREE3": tap the mic, say what you need, the app fills in the order.
 *
 * Listening uses the phone's own speech recognition (Google on Android, Apple
 * on iPhone, the browser on the web): free, fast, and it understands Lebanese
 * Arabic. Only the spoken *reply* needs the paid voice service, and that stays
 * behind the admin switch app_settings.assistant_voice.
 */
/** The language a message is in, so the answer comes back in it whatever the app's language is. */
function detectLang(text: string, fallback: 'ar' | 'en' | 'fr'): 'ar' | 'en' | 'fr' {
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  const low = ` ${text.toLowerCase().replace(/[.,!?;:]/g, ' ')} `;
  // Arabic written in Latin letters ("baddi 2 shawarma 3a el bayt")
  if (/ (baddi|badde|bade|badna|shu|chou|kif|kifak|ktir|habibi|yalla|3a|3al|min fadlak|lahon|hala2|halla2|marhaba|mrhba|ahlan) /.test(low)) return 'ar';
  if (/[àâçéèêëîïôùûüœ]/.test(low) || / (je|j'|voudrais|veux|bonjour|bonsoir|merci|svp|s'il|commande|commander|livraison|chez|deux|trois|une|un|mon|ma|est-ce|combien|où|quel|pour|avec|vous|salut) /.test(low)) return 'fr';
  return /[a-z]/.test(low) ? 'en' : fallback;
}

function Assistant() {
  const { t, lang, list } = useI18n();
  const { settings } = useAuth();
  const params = useLocalSearchParams<{ listen?: string }>();
  const [listening, setListening] = useState(false);
  const [canListen, setCanListen] = useState(true);
  const heard = useRef('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [answer, setAnswer] = useState('');
  // Earlier turns of this conversation: shown above, and sent so the assistant remembers them.
  const [history, setHistory] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const [action, setAction] = useState<AssistantAction | null>(null);
  const [typed, setTyped] = useState('');
  const [speakBack, setSpeakBack] = useState(true);
  // The language she SPEAKS (can differ from the app's language: Arabic voice in an English app).
  const [spoken, setSpoken] = useState<'ar' | 'en' | 'fr'>(lang);
  const retried = useRef(false);
  // Lebanese Arabic: the phones' own recognizers only know standard Arabic, so on phones the mic
  // is recorded and the server (OpenAI / Gemini, tuned for Lebanese) writes down what was said.
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const serverVoice = Platform.OS !== 'web'; // any language: the server writes down what was said
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    async (payload: { text?: string; audioUri?: string }) => {
      setBusy(true);
      setError(null);
      setAction(null);
      setAnswer('');
      // The last exchange moves into the history before the new question goes out.
      const past = said && answer ? [...history, { role: 'user' as const, text: said }, { role: 'assistant' as const, text: answer }] : history;
      if (past !== history) setHistory(past);
      setSaid(payload.text ?? said);
      const ask = (p: { text?: string; audioUri?: string }, language: 'ar' | 'en' | 'fr') =>
        askAssistant({ ...p, language, here: here.current, speak: voiceOn && speakBack, history: past });
      const first = payload.text ? detectLang(payload.text, lang) : lang;
      let out = await ask(payload, first);
      // A voice note comes back as text: if it was said in another language than the reply, answer again in the right one.
      if (out.transcript && !out.error && detectLang(out.transcript, lang) !== first) out = await ask({ text: out.transcript }, detectLang(out.transcript, lang));
      setBusy(false);
      if (out.error || (!out.reply && !out.transcript)) {
        setError(t(out.error === 'TRANSCRIPTION_FAILED' ? 'assistant.failed' : 'assistant.offline'));
        return;
      }
      if (out.transcript) setSaid(out.transcript);
      setAnswer(out.reply ?? '');
      setAction(out.action ?? null);
      if (speakBack && out.audio_url) playVoice(out.audio_url);
      // No server voice (no credits / offline): the phone reads it out instead, free.
      else if (speakBack && out.reply) Speech.speak(out.reply, { language: lang === 'ar' ? 'ar' : lang === 'fr' ? 'fr-FR' : 'en-US' });
      if (out.action) setTimeout(() => runAssistantAction(out.action as AssistantAction, support), 900);
    },
    [lang, speakBack, voiceOn, t, support, playVoice, said, answer, history],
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
    // Lebanese Arabic (ar-LB) isn't offered by every phone (iPhone has only ar-SA): retry once with standard Arabic.
    if (spoken === 'ar' && !retried.current && (e.error === 'language-not-supported' || e.error === 'service-not-allowed')) {
      retried.current = true;
      startListening('ar-SA');
      return;
    }
    setError(
      e.error === 'not-allowed'
        ? t('assistant.micDenied')
        : e.error === 'no-speech' || e.error === 'speech-timeout'
          ? lang === 'ar' ? 'ما سمعتك، جرّبي مرة تانية وإحكي أقرب للمايك 🎤' : "I didn't hear you, try again closer to the mic 🎤"
          : t('assistant.failed'),
    );
  });

  const startListening = useCallback((locale: string) => {
    heard.current = '';
    try {
      ExpoSpeechRecognitionModule.start({
        lang: locale,
        interimResults: true,
        continuous: false,
        maxAlternatives: 1,
        // Place names the recognizer should expect.
        contextualStrings: ['سريع', 'Saree3', 'الحمرا', 'الأشرفية', 'جونيه', 'بدارو', 'فردان', 'الضاحية', 'الحازمية', 'صيدا'],
        androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2500 },
      });
    } catch {
      setError(t('assistant.failed'));
    }
  }, [t]);

  const finishServerRecording = useCallback(async () => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    setListening(false);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch {}
    if (recorder.uri) send({ audioUri: recorder.uri });
  }, [recorder, send]);

  const toggleRecording = useCallback(async () => {
    if (busy) return;
    if (serverVoice) {
      if (listening) return finishServerRecording();
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setError(t('assistant.micDenied'));
        return;
      }
      stopVoice();
      setError(null);
      setSaid('');
      setAnswer('');
      setAction(null);
      try {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setListening(true);
        stopTimer.current = setTimeout(() => finishServerRecording(), 25000); // never records forever
      } catch {
        setError(t('assistant.failed'));
      }
      return;
    }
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
    retried.current = false;
    // Android's Google recognizer knows Lebanese Arabic; Apple's only knows ar-SA.
    startListening(spoken === 'en' ? 'en-US' : spoken === 'fr' ? 'fr-FR' : Platform.OS === 'ios' ? 'ar-SA' : 'ar-LB');
  }, [busy, listening, spoken, serverVoice, recorder, finishServerRecording, startListening, stopVoice, t]);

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
      <KeyboardAvoidingView behavior="padding" className="flex-1">
      <ScrollView contentContainerClassName="gap-4 p-5" keyboardShouldPersistTaps="handled">
        <View>
          <Text className="text-2xl font-bold text-navy">{t('assistant.title')}</Text>
          <Text className="text-gray-500">{t('assistant.subtitle')}</Text>
        </View>

        {!canListen && !serverVoice ? (
          <Card className="bg-brand-light">
            <Text className="text-center font-bold text-navy">🎤 {t('assistant.voiceUnavailable')}</Text>
          </Card>
        ) : null}

        {canListen || serverVoice ? (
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
          {serverVoice ? null : (<Row className="gap-2">
            <Chip label="🇱🇧 عربي" active={spoken === 'ar'} onPress={() => setSpoken('ar')} />
            <Chip label="English" active={spoken === 'en'} onPress={() => setSpoken('en')} />
            <Chip label="Français" active={spoken === 'fr'} onPress={() => setSpoken('fr')} />
          </Row>)}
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

        {history.map((h, i) => (
          <Card key={i} className={h.role === 'assistant' ? 'bg-navy opacity-80' : 'opacity-80'}>
            <Text className={h.role === 'assistant' ? 'text-white' : 'text-navy'}>{h.text}</Text>
          </Card>
        ))}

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
              placeholder={t('assistant.typeHint')}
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
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function AssistantScreen() {
  return (
    <SignInGate>
      <Assistant />
    </SignInGate>
  );
}
