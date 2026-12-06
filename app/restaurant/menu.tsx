import { useCallback, useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { Alert, Image, Platform, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { useMyRestaurants } from '@/lib/restaurantApp';
import { categoryName, getMenu, groupMenu, itemImageUrl, itemName, restaurantName } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { MenuItem } from '@/types/db';

/** Deleting a dish can't be undone: ask first (a stray tap next to "Change price" used to delete it). */
function askDelete(item: MenuItem, onChanged: () => void, t: (k: string, v?: Record<string, string>) => string) {
  const go = async () => {
    const { error } = await supabase.from('menu_items').delete().eq('id', item.id);
    if (error) {
      const msg = t('kitchen.newDish.deleteFailed', { name: item.name });
      Platform.OS === 'web' ? globalThis.alert?.(msg) : Alert.alert('🗑', msg);
    }
    onChanged();
  };
  const q = t('kitchen.newDish.deleteAsk', { name: item.name });
  if (Platform.OS === 'web') { if (globalThis.confirm?.(q)) go(); return; }
  Alert.alert('🗑', q, [{ text: t('common.cancel'), style: 'cancel' }, { text: t('kitchen.newDish.delete'), style: 'destructive', onPress: go }]);
}

/** The restaurant's own menu: sold out / back on, and prices. */
export default function RestaurantMenu() {
  const { t, lang, textStart } = useI18n();
  const { session } = useAuth();
  const { places } = useMyRestaurants(session?.user.id);
  const router = useRouter();
  const place = places[0] ?? null;
  const [items, setItems] = useState<MenuItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!place) return;
    setItems(await getMenu(place.id, true, true));
  }, [place?.id]);
  useEffect(() => { load(); }, [load]);

  const sections = groupMenu(items);
  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="gap-3 p-4 pb-24" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Text className={`text-2xl font-black text-navy ${textStart}`}>{place ? restaurantName(place, lang) : ''}</Text>
        <Text className={`text-sm text-gray-500 ${textStart}`}>{t('kitchen.menuHint')}</Text>
        <Button title={t('kitchen.import.button')} onPress={() => router.push('/restaurant/import-menu')} />
        {place ? <AddDish restaurantId={place.id} onAdded={load} sections={[...new Set(items.map((i) => i.category).filter(Boolean))] as string[]} /> : null}
        {sections.map((s) => (
          <View key={s.key} className="gap-2">
            <Text className={`mt-2 text-lg font-black text-navy ${textStart}`}>{categoryName(s.items[0], lang)}</Text>
            {s.items.map((i) => <DishRow key={i.id} item={i} slug={place?.slug ?? ''} onChanged={load} />)}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function DishRow({ item, slug, onChanged }: { item: MenuItem; slug: string; onChanged: () => void }) {
  const { t, lang, row, textStart } = useI18n();
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(String(item.price_lbp));
  const [busy, setBusy] = useState(false);

  const save = async (patch: { p_available?: boolean; p_price_lbp?: number }) => {
    setBusy(true);
    await supabase.rpc('restaurant_set_dish', { p_item: item.id, p_available: patch.p_available ?? null, p_price_lbp: patch.p_price_lbp ?? null });
    setBusy(false);
    setEditing(false);
    onChanged();
  };

  // The restaurant changes its own dish photo (storage policy: its own <slug>/ folder, migration 052).
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const changePhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (res.canceled || !slug) return;
    const a = res.assets[0];
    const type = a.mimeType ?? 'image/jpeg';
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const body = await (await fetch(a.uri)).arrayBuffer();
      const path = `${slug}/dish-${item.id}-${Date.now()}.${type.split('/')[1] ?? 'jpg'}`;
      const { error } = await supabase.storage.from('restaurants').upload(path, body, { contentType: type, upsert: false });
      if (error) throw error;
      const { error: e2 } = await supabase.from('menu_items').update({ image_path: path }).eq('id', item.id);
      if (e2) throw e2;
      onChanged();
    } catch (e) {
      setPhotoError(String((e as Error).message ?? e));
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <Card className={`gap-2 ${item.is_available ? '' : 'opacity-60'}`}>
      <View className={`${row} items-center justify-between gap-3`}>
        <Pressable onPress={changePhoto} disabled={photoBusy} accessibilityLabel={t('kitchen.changePhoto')}
          className="h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-cream">
          {item.image_path ? (
            <Image source={{ uri: itemImageUrl(item)! }} style={{ width: 64, height: 64 }} resizeMode="cover" />
          ) : (
            <Text className="text-2xl">📷</Text>
          )}
        </Pressable>
        <View className="flex-1">
          <Text className={`font-bold text-navy ${textStart}`}>{itemName(item, lang)}</Text>
          <Text className={`text-sm text-navy-soft ${textStart}`}>{formatLbp(Number(item.price_lbp), lang)}</Text>
        </View>
        <View className="items-center">
          <Switch value={item.is_available} disabled={busy} onValueChange={(v) => save({ p_available: v })} />
          <Text className="text-[11px] font-bold text-gray-500">{item.is_available ? t('kitchen.available') : t('kitchen.soldOut')}</Text>
        </View>
      </View>
      {editing ? (
        <View className={`${row} items-center gap-2`}>
          <TextInput value={price} onChangeText={setPrice} keyboardType="number-pad" className="flex-1 rounded-xl bg-cream px-3 py-2 text-navy" />
          <Button title={t('common.save')} loading={busy} onPress={() => save({ p_price_lbp: Number(price.replace(/\D/g, '')) || item.price_lbp })} />
        </View>
      ) : (
        <View className={`${row} gap-4`}>
          <Text className={`text-xs font-bold text-brand-ink ${textStart}`} onPress={() => setEditing(true)}>✏️ {t('kitchen.changePrice')}</Text>
          <Text className={`text-xs font-bold text-brand-ink ${textStart}`} onPress={changePhoto}>📷 {photoBusy ? '…' : item.image_path ? t('kitchen.changePhoto') : t('kitchen.addPhoto')}</Text>
          <Text className="text-xs font-bold text-danger" onPress={() => askDelete(item, onChanged, t)}>🗑 {t('kitchen.newDish.delete')}</Text>
        </View>
      )}
      {photoError ? <Text className="text-xs text-danger">{photoError}</Text> : null}
    </Card>
  );
}
  
  function AddDish({ restaurantId, onAdded, sections }: { restaurantId: string; onAdded: () => void; sections: string[] }) {
    const { t, textStart } = useI18n();
    const [name, setName] = useState('');
    const [category, setCategory] = useState('');
    const [price, setPrice] = useState('');
    const [desc, setDesc] = useState('');
    const [error, setError] = useState('');
    const add = async () => {
      setError('');
      const { error: e } = await supabase.from('menu_items').insert({
        restaurant_id: restaurantId,
        name: name.trim(),
        category: category.trim(),
        price_lbp: Number(price.replace(/\D/g, '')),
        description: desc.trim() || null,
        sort: 9999,
      });
      if (e) return setError(e.message);
      setName(''); setPrice(''); setDesc('');
      onAdded();
    };
    return (
      <Card className="gap-2">
        <Text className={`font-black text-navy ${textStart}`}>➕ {t('kitchen.newDish.title')}</Text>
        <TextInput placeholder={t('kitchen.newDish.name')} value={name} onChangeText={setName} className="rounded-xl bg-cream px-3 py-2 text-navy" />
        <TextInput placeholder={t('kitchen.newDish.section')} value={category} onChangeText={setCategory} className="rounded-xl bg-cream px-3 py-2 text-navy" />
        {/* Pick an existing section, so a typo doesn't make a second "Sandwich" section. */}
        <View className="flex-row flex-wrap gap-2">
          {sections.map((c) => (
            <Pressable key={c} onPress={() => setCategory(c)} className={`rounded-full px-3 py-1.5 ${category === c ? 'bg-brand' : 'bg-cream'}`}>
              <Text className="text-xs font-bold text-navy">{c}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput placeholder={t('kitchen.newDish.price')} value={price} onChangeText={setPrice} keyboardType="number-pad" className="rounded-xl bg-cream px-3 py-2 text-navy" />
        <TextInput placeholder={t('kitchen.newDish.desc')} value={desc} onChangeText={setDesc} className="rounded-xl bg-cream px-3 py-2 text-navy" />
        <Button title={t('kitchen.newDish.add')} onPress={add} disabled={!name.trim() || !category.trim() || !price} />
        {error ? <Text className="text-xs text-danger">{error}</Text> : null}
      </Card>
    );
  }