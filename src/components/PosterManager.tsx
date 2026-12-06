import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { Image, Switch, Text, View } from 'react-native';
import { Button, Card, Chip, Row } from '@/components/ui';
import { posterUrl, type RestaurantPoster } from '@/lib/offers';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

const LENGTHS = [7, 14, 30, 0] as const; // days; 0 = until removed
const beirutDay = (plusDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut' }).format(new Date(Date.now() + plusDays * 864e5));

/** Offer images for one restaurant: pick one from the phone (no cropping), choose how long it runs. */
export function PosterManager({ restaurantId, slug }: { restaurantId: string; slug: string }) {
  const { t, textStart } = useI18n();
  const [list, setList] = useState<RestaurantPoster[]>([]);
  const [length, setLength] = useState<(typeof LENGTHS)[number]>(14);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<{ id: string; name: string }[]>([]);
  const [linkItem, setLinkItem] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('restaurant_posters').select('*').eq('restaurant_id', restaurantId).order('created_at', { ascending: false });
    setList((data as RestaurantPoster[]) ?? []);
  }, [restaurantId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    supabase.from('menu_items').select('id, name').eq('restaurant_id', restaurantId).order('name').then(({ data }) => setItems((data as { id: string; name: string }[]) ?? []));
  }, [restaurantId]);

  const add = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.85 });
    if (res.canceled) return;
    const a = res.assets[0];
    const type = a.mimeType ?? 'image/jpeg';
    setBusy(true);
    setError('');
    try {
      const body = await (await fetch(a.uri)).arrayBuffer();
      if (!body.byteLength) throw new Error('EMPTY_FILE');
      const path = `${slug}/posters/poster-${Date.now()}.${type.split('/')[1] ?? 'jpg'}`;
      const { error: e1 } = await supabase.storage.from('restaurants').upload(path, body, { contentType: type, upsert: false });
      if (e1) throw e1;
      const { error: e2 } = await supabase.from('restaurant_posters').insert({ restaurant_id: restaurantId, image_path: path, ends_on: length ? beirutDay(length - 1) : null, menu_item_id: linkItem });
      if (e2) throw e2;
      load();
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const setActive = async (p: RestaurantPoster, on: boolean) => {
    await supabase.from('restaurant_posters').update({ is_active: on }).eq('id', p.id);
    load();
  };
  const remove = async (p: RestaurantPoster) => {
    await supabase.from('restaurant_posters').delete().eq('id', p.id);
    await supabase.storage.from('restaurants').remove([p.image_path]).catch(() => {});
    load();
  };

  const today = beirutDay();
  return (
    <Card className="gap-3">
      <Text className={`text-lg font-black text-navy ${textStart}`}>🖼️ {t('offers.posterTitle')}</Text>
      <Text className={`text-sm text-gray-500 ${textStart}`}>{t('offers.posterHint')}</Text>
      <View className="flex-row flex-wrap gap-2">
        {LENGTHS.map((n) => (
          <Chip key={n} label={n ? t('offers.forDays', { n }) : t('offers.noEnd')} active={length === n} onPress={() => setLength(n)} />
        ))}
      </View>
      {items.length ? (
        <View className="gap-2">
          <Text className={`text-sm font-bold text-navy ${textStart}`}>{t('offers.posterLink')}</Text>
          <View className="flex-row flex-wrap gap-2">
            <Chip label={t('offers.posterNoLink')} active={linkItem == null} onPress={() => setLinkItem(null)} />
            {items.map((it) => <Chip key={it.id} label={it.name} active={linkItem === it.id} onPress={() => setLinkItem(it.id)} />)}
          </View>
        </View>
      ) : null}
      <Button title={t('offers.posterAdd')} onPress={add} loading={busy} />
      {error ? <Text className="text-xs text-danger">{error}</Text> : null}
      {list.map((p) => {
        const ended = !!p.ends_on && p.ends_on < today;
        return (
          <Row key={p.id} className={`items-center gap-3 ${p.is_active && !ended ? '' : 'opacity-60'}`}>
            <Image source={{ uri: posterUrl(p.image_path) }} style={{ width: 54, height: 96, borderRadius: 10 }} resizeMode="cover" />
            <View className="flex-1 gap-1">
              {p.menu_item_id ? <Text className={`text-xs font-bold text-navy ${textStart}`}>🛒 {items.find((i) => i.id === p.menu_item_id)?.name ?? ''}</Text> : null}
              <Text className={`text-xs text-navy-soft ${textStart}`}>{p.ends_on ? t('offers.until', { date: p.ends_on }) : t('offers.noEnd')}</Text>
              <Text className={`text-xs font-bold ${p.is_active && !ended ? 'text-success' : 'text-gray-500'} ${textStart}`}>{ended ? t('offers.ended') : p.is_active ? t('offers.liveNow') : t('offers.paused')}</Text>
              <Text className="self-start text-xs font-bold text-danger" onPress={() => remove(p)}>🗑 {t('offers.delete')}</Text>
            </View>
            {!ended ? <Switch value={p.is_active} onValueChange={(v) => setActive(p, v)} /> : null}
          </Row>
        );
      })}
    </Card>
  );
}
