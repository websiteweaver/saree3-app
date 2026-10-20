import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { Button, Card, Field, Row, useAndroidBottomInset } from './ui';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { CancelReason } from '@/types/db';

const REASONS: CancelReason[] = ['CHANGED_MIND', 'TOO_LONG', 'WRONG_ADDRESS', 'FOUND_OTHER', 'BY_MISTAKE', 'OTHER'];

type Props = {
  visible: boolean;
  orderId: string;
  /** Already picked up: cancelling is no longer the customer's to make. */
  afterPickup?: boolean;
  onClose: () => void;
  onCancelled: () => void;
  onSupport: () => void;
};

/**
 * Cancelling an order, with the reason attached. The reason isn't bureaucracy:
 * it's how we find out whether captains are too slow in a particular area.
 */
export function CancelSheet({ visible, orderId, afterPickup, onClose, onCancelled, onSupport }: Props) {
  const { t, row } = useI18n();
  const navBar = useAndroidBottomInset();
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!reason) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc('cancel_order', {
      p_order_id: orderId,
      p_reason: reason,
      p_note: note.trim() || null,
    });
    setBusy(false);
    if (err) {
      setError(t(`errors.${rpcErrorKey(err.message)}`));
      return;
    }
    onCancelled();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} className="flex-1 justify-end bg-black/40">
        <Pressable onPress={() => {}} className="rounded-t-3xl bg-cream p-5" style={{ paddingBottom: 32 + navBar }}>
          <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-gray-300" />

          {afterPickup ? (
            <Card className="gap-3">
              <Text className="text-base font-bold text-navy">{t('cancel.tooLateTitle')}</Text>
              <Text className="text-gray-600">{t('cancel.tooLateBody')}</Text>
              <Button title={t('common.support')} variant="navy" onPress={onSupport} />
              <Button title={t('common.close')} variant="ghost" onPress={onClose} />
            </Card>
          ) : (
            <>
              <Text className="mb-1 text-xl font-black text-navy">{t('cancel.title')}</Text>
              <Text className="mb-4 text-sm text-gray-500">{t('cancel.why')}</Text>

              <View className="mb-4 gap-2">
                {REASONS.map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => setReason(r)}
                    className={`${row} items-center gap-3 rounded-2xl px-4 py-3 ${reason === r ? 'bg-navy' : 'bg-white'}`}
                  >
                    <Text className={`text-base ${reason === r ? 'text-white' : 'text-navy'}`}>
                      {reason === r ? '◉' : '○'}
                    </Text>
                    <Text className={`flex-1 ${reason === r ? 'font-bold text-white' : 'text-navy'}`}>
                      {t(`cancel.reasons.${r}`)}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {reason === 'OTHER' ? (
                <Field value={note} onChangeText={setNote} placeholder={t('cancel.notePlaceholder')} multiline />
              ) : null}

              {error ? <Text className="mb-2 text-center font-semibold text-danger">{error}</Text> : null}

              <Button title={t('cancel.confirm')} variant="danger" onPress={submit} loading={busy} disabled={!reason} />
              <Button title={t('cancel.keep')} variant="ghost" onPress={onClose} />
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
