import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { formatLbp } from '@/lib/format';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order } from '@/types/db';
import { Button, Chip, Field, Row } from './ui';

const TIPS = [0, 50000, 100000, 200000];

export function RateOrder({ order, onDone }: { order: Order; onDone: (o: Order) => void }) {
  const { t, lang } = useI18n();
  const [stars, setStars] = useState(5);
  const [tip, setTip] = useState(0);
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .rpc('rate_order', { p_order_id: order.id, p_rating: stars, p_comment: comment, p_tip_lbp: tip })
      .single();
    setLoading(false);
    if (err) setError(t(`errors.${rpcErrorKey(err.message)}`));
    else onDone(data as Order);
  };

  return (
    <View className="gap-3">
      <Text className="text-center text-lg font-black text-navy">{t('client.rate.title')}</Text>
      <Row className="justify-center gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setStars(n)} hitSlop={6}>
            <Text className={`text-4xl ${n <= stars ? 'opacity-100' : 'opacity-25'}`}>⭐</Text>
          </Pressable>
        ))}
      </Row>
      <Text className="font-semibold text-navy-soft">{t('client.rate.tip')}</Text>
      <Row className="flex-wrap gap-2">
        {TIPS.map((v) => (
          <Chip key={v} label={v === 0 ? t('client.rate.noTip') : formatLbp(v, lang)} active={tip === v} onPress={() => setTip(v)} />
        ))}
      </Row>
      <Field placeholder={t('client.rate.comment')} value={comment} onChangeText={setComment} multiline />
      {error ? <Text className="text-center text-danger">{error}</Text> : null}
      <Button title={t('client.rate.submit')} onPress={submit} loading={loading} />
    </View>
  );
}
