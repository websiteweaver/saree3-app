import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PosterManager } from '@/components/PosterManager';
import { Button, Card, Chip, Row } from '@/components/ui';
import { offerDaysLabel, offerLive, weekdayName, WEEKDAYS, type RestaurantOffer } from '@/lib/offers';
import { useMyRestaurants } from '@/lib/restaurantApp';
import { categoryName, getMenu, restaurantName } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { MenuItem } from '@/types/db';

/** Beirut date as YYYY-MM-DD, plus N days. */
const beirutDay = (plusDays = 0) => {
  const d = new Date(Date.now() + plusDays * 864e5);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut' }).format(d);
};
const LENGTHS = [7, 14, 30, 0] as const; // days; 0 = no end date

/** The restaurant's own offers: e.g. 25% Mon–Thu for a month, on the whole menu or one section. */
export default function RestaurantOffers() {
  const { t, lang, row, textStart } = useI18n();
  const { session } = useAuth();
  const { places } = useMyRestaurants(session?.user.id);
  const place = places[0] ?? null;
  const [offers, setOffers] = useState<RestaurantOffer[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // New offer form
  const [pct, setPct] = useState('20');
  const [days, setDays] = useState<number[]>([]);
  const [length, setLength] = useState<(typeof LENGTHS)[number]>(30);
  const [category, setCategory] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!place) return;
    const [{ data }, menu] = await Promise.all([
      supabase.from('menu_offers').select('*').eq('restaurant_id', place.id).order('created_at', { ascending: false }),
      getMenu(place.id, true, true),
    ]);
    setOffers((data as RestaurantOffer[]) ?? []);
    setItems(menu);
  }, [place?.id]);
  useEffect(() => { load(); }, [load]);

  // One chip per menu section (by the section's first dish, for its translated name).
  const sections = useMemo(() => {
    const seen = new Map<string, MenuItem>();
    for (const i of items) if (i.category && !seen.has(i.category)) seen.set(i.category, i);
    return [...seen.values()];
  }, [items]);

  const pctNum = Number(pct.replace(/\D/g, ''));
  const valid = pctNum >= 1 && pctNum <= 90;

  const add = async () => {
    if (!place || !valid) return;
    setSaving(true);
    setError('');
    const { error: e } = await supabase.from('menu_offers').insert({
      restaurant_id: place.id,
      pct: pctNum,
      days: days.length === 7 ? [] : [...days].sort(),
      starts_on: beirutDay(),
      ends_on: length ? beirutDay(length - 1) : null,
      applies_to: category ? 'CATEGORY' : 'ALL',
      category,
      note_ar: note.trim() || null,
      note_en: note.trim() || null,
    });
    setSaving(false);
    if (e) return setError(e.message);
    setPct('20'); setDays([]); setLength(30); setCategory(null); setNote('');
    load();
  };

  const setActive = async (o: RestaurantOffer, on: boolean) => {
    await supabase.from('menu_offers').update({ is_active: on }).eq('id', o.id);
    load();
  };
  // The offer's reel: picked from the phone, uploaded to the restaurant's own folder.
  const [videoBusy, setVideoBusy] = useState<number | null>(null);
  const addVideo = async (o: RestaurantOffer) => {
    if (!place) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], videoMaxDuration: 60, quality: 0.7 });
    if (res.canceled) return;
    const a = res.assets[0];
    if (a.fileSize && a.fileSize > 45 * 1024 * 1024) return setError(t('offers.videoTooBig'));
    setVideoBusy(o.id); setError('');
    try {
      const body = await (await fetch(a.uri)).arrayBuffer();
      const path = `${place.slug}/offers/offer-${o.id}-${Date.now()}.mp4`;
      const { error: e1 } = await supabase.storage.from('restaurants').upload(path, body, { contentType: a.mimeType ?? 'video/mp4' });
      if (e1) throw e1;
      const { error: e2 } = await supabase.from('menu_offers').update({ video_path: path }).eq('id', o.id);
      if (e2) throw e2;
      load();
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setVideoBusy(null);
    }
  };
  const removeVideo = async (o: RestaurantOffer) => {
    await supabase.from('menu_offers').update({ video_path: null }).eq('id', o.id);
    load();
  };

  const remove = async (o: RestaurantOffer) => {
    await supabase.from('menu_offers').delete().eq('id', o.id);
    load();
  };

  const today = beirutDay();
  const sectionLabel = (c: string | null) => {
    if (!c) return t('offers.wholeMenu');
    const i = sections.find((s) => s.category === c);
    return i ? categoryName(i, lang) : c;
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <ScrollView
        contentContainerClassName="gap-3 p-4 pb-24"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <Text className={`text-2xl font-black text-navy ${textStart}`}>{place ? restaurantName(place, lang) : ''}</Text>
        <Text className={`text-sm text-gray-500 ${textStart}`}>{t('offers.hint')}</Text>

        <Card className="gap-3">
          <Text className={`text-lg font-black text-navy ${textStart}`}>🔥 {t('offers.new')}</Text>

          <Text className={`text-sm font-semibold text-navy-soft ${textStart}`}>{t('offers.pct')}</Text>
          <Row className="items-center gap-2">
            <TextInput value={pct} onChangeText={setPct} keyboardType="number-pad" maxLength={2} className="w-20 rounded-xl bg-cream px-3 py-2 text-center text-lg font-black text-navy" />
            <Text className="text-lg font-black text-navy">%</Text>
            {[10, 15, 20, 25, 30, 50].map((p) => <Chip key={p} label={`${p}%`} active={pctNum === p} onPress={() => setPct(String(p))} />)}
          </Row>

          <Text className={`text-sm font-semibold text-navy-soft ${textStart}`}>{t('offers.days')}</Text>
          <View className={`${row} flex-wrap gap-2`}>
            <Chip label={t('offers.everyDay')} active={!days.length || days.length === 7} onPress={() => setDays([])} />
            {WEEKDAYS.map((d) => (
              <Chip key={d} label={weekdayName(d, lang)} active={days.includes(d) && days.length < 7}
                onPress={() => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))} />
            ))}
          </View>

          <Text className={`text-sm font-semibold text-navy-soft ${textStart}`}>{t('offers.length')}</Text>
          <View className={`${row} flex-wrap gap-2`}>
            {LENGTHS.map((n) => (
              <Chip key={n} label={n ? t('offers.forDays', { n }) : t('offers.noEnd')} active={length === n} onPress={() => setLength(n)} />
            ))}
          </View>

          <Text className={`text-sm font-semibold text-navy-soft ${textStart}`}>{t('offers.on')}</Text>
          <View className={`${row} flex-wrap gap-2`}>
            <Chip label={t('offers.wholeMenu')} active={!category} onPress={() => setCategory(null)} />
            {sections.map((s) => (
              <Chip key={s.category} label={categoryName(s, lang)} active={category === s.category} onPress={() => setCategory(s.category)} />
            ))}
          </View>

          <TextInput value={note} onChangeText={setNote} placeholder={t('offers.notePlaceholder')} className="rounded-xl bg-cream px-3 py-2 text-navy" />

          <Text className={`text-sm font-bold text-brand-ink ${textStart}`}>
            {valid ? t('offers.preview', { pct: pctNum, days: offerDaysLabel(days, lang), on: sectionLabel(category) }) : t('offers.pctError')}
          </Text>
          <Button title={t('offers.start')} onPress={add} loading={saving} disabled={!valid || !place} />
          {error ? <Text className="text-xs text-danger">{error}</Text> : null}
        </Card>

        {place ? <PosterManager restaurantId={place.id} slug={place.slug} /> : null}

        <Text className={`mt-2 text-lg font-black text-navy ${textStart}`}>{t('offers.mine')}</Text>
        {!offers.length ? <Text className={`text-sm text-gray-500 ${textStart}`}>{t('offers.none')}</Text> : null}
        {offers.map((o) => {
          const live = offerLive(o, today);
          const ended = !!o.ends_on && o.ends_on < today;
          return (
            <Card key={o.id} className={`gap-2 ${o.is_active && !ended ? '' : 'opacity-60'}`}>
              <Row className="items-center justify-between gap-3">
                <View className="flex-1">
                  <Text className={`text-lg font-black text-navy ${textStart}`}>🔥 {o.pct}% · {sectionLabel(o.applies_to === 'CATEGORY' ? o.category : null)}</Text>
                  <Text className={`text-sm text-navy-soft ${textStart}`}>
                    {offerDaysLabel(o.days, lang)} · {o.ends_on ? t('offers.until', { date: o.ends_on }) : t('offers.noEnd')}
                  </Text>
                  <Text className={`text-xs font-bold ${live ? 'text-success' : 'text-gray-500'} ${textStart}`}>
                    {ended ? t('offers.ended') : live ? t('offers.liveNow') : o.is_active ? t('offers.notToday') : t('offers.paused')}
                  </Text>
                </View>
                {!ended ? <Switch value={o.is_active} onValueChange={(v) => setActive(o, v)} /> : null}
              </Row>
              {!ended ? (
                <Text className="self-start text-sm font-bold text-brand-ink" onPress={() => (videoBusy ? null : addVideo(o))}>
                  {videoBusy === o.id ? `⏳ ${t('offers.videoUploading')}` : o.video_path ? `🎬 ${t('offers.videoReplace')}` : `🎬 ${t('offers.videoAdd')}`}
                </Text>
              ) : null}
              {o.video_path ? <Text className="self-start text-xs text-gray-500" onPress={() => removeVideo(o)}>✕ {t('offers.videoRemove')}</Text> : null}
              <Text className="self-start text-xs font-bold text-danger" onPress={() => remove(o)}>🗑 {t('offers.delete')}</Text>
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
