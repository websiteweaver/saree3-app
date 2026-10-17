import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { flush, onQueueChange, startQueueWorker, type PendingAction } from '@/lib/offline-queue';
import { useI18n } from '@/providers/LanguageProvider';

/**
 * A quiet line at the top of the captain's screens: what he tapped while the
 * signal was gone, and that we're still sending. It never blocks him.
 */
export function PendingSync({ className = '' }: { className?: string }) {
  const { t, row } = useI18n();
  const [queue, setQueue] = useState<PendingAction[]>([]);
  const [sending, setSending] = useState(false);

  useEffect(() => onQueueChange(setQueue), []);
  useEffect(() => startQueueWorker(), []);

  if (!queue.length) return null;

  return (
    <View className={`rounded-2xl bg-navy px-4 py-3 ${className}`}>
      <View className={`${row} items-center justify-between gap-3`}>
        <View className="flex-1">
          <Text className="font-bold text-white">📴 {t('driver.sync.title', { n: String(queue.length) })}</Text>
          <Text className="mt-0.5 text-xs text-white/70">{t('driver.sync.body')}</Text>
        </View>
        <Pressable
          onPress={async () => {
            setSending(true);
            await flush();
            setSending(false);
          }}
          className="rounded-full bg-white/15 px-3 py-2"
        >
          <Text className="text-xs font-bold text-white">
            {sending ? t('common.loading') : t('driver.sync.retry')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
