import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { hoursLabel } from '@/lib/hours';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Restaurant } from '@/types/db';
import { Button, Card, Field, Row } from './ui';

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const short = (v?: string | null) => (v ? v.slice(0, 5) : '');

/** Restaurant app: the kitchen sets its own opening hours (Beirut time). Closing after midnight is fine. */
export function HoursEditor({ place, onSaved }: { place: Restaurant; onSaved: () => void }) {
  const { t, lang, textStart } = useI18n();
  const [editing, setEditing] = useState(false);
  const [opens, setOpens] = useState(short(place.opens_at));
  const [closes, setCloses] = useState(short(place.closes_at));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setOpens(short(place.opens_at)); setCloses(short(place.closes_at)); }, [place.id, place.opens_at, place.closes_at]);

  const save = async (o: string | null, c: string | null) => {
    setSaving(true);
    setError('');
    const { error: e } = await supabase.rpc('restaurant_set_hours', { p_restaurant: place.id, p_opens: o, p_closes: c });
    setSaving(false);
    if (e) return setError(e.message);
    setEditing(false);
    onSaved();
  };
  const ok = HHMM.test(opens.trim()) && HHMM.test(closes.trim());

  return (
    <Card>
      <Pressable onPress={() => setEditing((v) => !v)}>
        <Row className="items-center justify-between">
          <Text className={`flex-1 font-bold text-navy ${textStart}`}>🕙 {t('kitchen.hoursTitle')}</Text>
          <Text className="font-semibold text-navy">{hoursLabel(place, lang) ?? t('kitchen.hoursNone')}  ✏️</Text>
        </Row>
      </Pressable>
      {editing ? (
        <View className="mt-3">
          <Row className="gap-3">
            <View className="flex-1"><Field label={t('kitchen.opensAt')} value={opens} onChangeText={setOpens} placeholder="10:00" keyboardType="numbers-and-punctuation" /></View>
            <View className="flex-1"><Field label={t('kitchen.closesAt')} value={closes} onChangeText={setCloses} placeholder="03:00" keyboardType="numbers-and-punctuation" /></View>
          </Row>
          <Text className={`mb-3 text-xs text-gray-500 ${textStart}`}>{t('kitchen.hoursHint')}</Text>
          <Button title={t('kitchen.hoursSave')} onPress={() => save(opens.trim(), closes.trim())} disabled={!ok} loading={saving} />
          <Button className="mt-2" variant="ghost" title={t('kitchen.hoursClear')} onPress={() => save(null, null)} />
          {error ? <Text className="mt-2 text-center text-danger">{error}</Text> : null}
        </View>
      ) : null}
    </Card>
  );
}
