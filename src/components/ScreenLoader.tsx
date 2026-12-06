import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useI18n } from '@/providers/LanguageProvider';
import { Button } from './ui';

/**
 * Shown while a screen's data loads. If nothing arrives (weak signal), it
 * offers Retry and Back instead of leaving an empty screen.
 */
export function ScreenLoader({ onRetry, onBack }: { onRetry: () => void; onBack: () => void }) {
  const { t } = useI18n();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const h = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(h);
  }, []);
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-cream p-8">
      <ActivityIndicator size="large" color="#F86205" />
      {slow ? (
        <>
          <Text className="text-center text-base font-bold text-navy">{t('errors.loadFailed')}</Text>
          <Button title={t('common.retry')} onPress={() => { setSlow(false); onRetry(); }} className="w-48" />
          <Button title={t('common.back')} variant="ghost" onPress={onBack} className="w-48" />
        </>
      ) : null}
    </View>
  );
}
