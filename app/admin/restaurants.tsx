import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, BackHandler, Image, Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { PageHeader } from '@/components/admin';
import { PosterManager } from '@/components/PosterManager';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { getMenu, groupMenu, itemImageUrl, listRestaurants, logoUrl, resolveLatLng } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { MenuItem, PlaceKind, Restaurant } from '@/types/db';

const KINDS: PlaceKind[] = ['restaurant', 'bakery', 'shop'];

function KindPicker({ value, onChange }: { value: PlaceKind; onChange: (k: PlaceKind) => void }) {
  const { t } = useI18n();
  return (
    <View className="mb-3">
      <Text className="mb-1.5 text-sm font-semibold text-navy-soft">{t('restaurants.admin.kind')}</Text>
      <Row className="flex-wrap gap-2">
        {KINDS.map((k) => (
          <Chip key={k} label={t(`restaurants.sections.${k}`)} active={value === k} onPress={() => onChange(k)} />
        ))}
      </Row>
    </View>
  );
}

const say = (msg: string) => (Platform.OS === 'web' ? window.alert(msg) : Alert.alert(msg));
const confirmThen = (msg: string, go: () => void) => {
  if (Platform.OS === 'web') {
    if (window.confirm(msg)) go();
  } else {
    Alert.alert(msg, undefined, [{ text: '✕', style: 'cancel' }, { text: 'OK', style: 'destructive', onPress: go }]);
  }
};
const digits = (s: string) => s.replace(/[^\d]/g, '');

/** Admin: restaurants customers can order from, their logo, location and menu. No phone numbers here. */
/** Restaurants, bakeries and shops each get their own admin page (same editor, one kind each). */
export default function AdminRestaurants() {
  return <AdminPlaces only="restaurant" />;
}

export function AdminPlaces({ only }: { only: PlaceKind }) {
  const { t, lang } = useI18n();
  const [all, setList] = useState<Restaurant[]>([]);
  const list = all.filter((r) => (r.kind ?? 'restaurant') === only);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => setList(await listRestaurants(true)), []);
  useEffect(() => { load(); }, [load]);

  const current = list.find((r) => r.id === selected) ?? null;

  // Android back inside a restaurant returns to the list (instead of leaving the page).
  useEffect(() => {
    if (!selected) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelected(null);
      return true;
    });
    return () => sub.remove();
  }, [selected]);

  return (
    <View className="flex-1">
      <PageHeader
        title={current ? current.name : t(`admin.nav.${only === 'restaurant' ? 'restaurants' : only === 'bakery' ? 'bakeries' : 'shops'}`)}
        right={current ? <Button title={t('restaurants.admin.back')} variant="outline" onPress={() => setSelected(null)} /> : undefined}
      />
      {current ? (
        <RestaurantEditor key={current.id} restaurant={current} onChanged={load} />
      ) : (
        <ScrollView contentContainerClassName="gap-3 p-4">
          {list.map((r) => {
            const logo = logoUrl(r);
            return (
              <Pressable key={r.id} onPress={() => setSelected(r.id)}>
                <Card>
                  <Row className="items-center gap-3">
                    <View className="h-14 w-14 overflow-hidden rounded-xl bg-cream">
                      {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} /> : null}
                    </View>
                    <View className="flex-1">
                      <Text className="text-lg font-black text-navy">{lang === 'ar' ? r.name_ar : r.name}</Text>
                      <Text className="text-sm text-gray-500">
                        {r.is_active ? '🟢' : '⚪️'} {r.is_active ? t('restaurants.admin.visible') : '—'} {r.lat == null ? ` · 📍 ${t('restaurants.admin.needsLocation')}` : ''}
                      </Text>
                    </View>
                    <Text className="text-navy">›</Text>
                  </Row>
                </Card>
              </Pressable>
            );
          })}
          <NewRestaurant kind0={only} onCreated={async (id) => { await load(); setSelected(id); }} />
        </ScrollView>
      )}
    </View>
  );
}

function NewRestaurant({ onCreated, kind0 }: { onCreated: (id: string) => void; kind0: PlaceKind }) {
  const { t } = useI18n();
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [slug, setSlug] = useState('');
  const [kind, setKind] = useState<PlaceKind>(kind0);

  const create = async () => {
    const { data, error } = await supabase
      .from('restaurants')
      .insert({ kind, name: nameEn.trim(), name_ar: nameAr.trim(), slug: slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') })
      .select('id')
      .single();
    if (error) return say(error.message);
    setNameEn(''); setNameAr(''); setSlug('');
    onCreated((data as { id: string }).id);
  };

  return (
    <Card>
      <Text className="mb-3 text-lg font-black text-navy">{t('restaurants.admin.newRestaurant')}</Text>
      <KindPicker value={kind} onChange={setKind} />
      <Field label={t('restaurants.admin.nameEn')} value={nameEn} onChangeText={setNameEn} />
      <Field label={t('restaurants.admin.nameAr')} value={nameAr} onChangeText={setNameAr} />
      <Field label={t('restaurants.admin.slug')} value={slug} onChangeText={setSlug} autoCapitalize="none" />
      <Button title={t('common.save')} onPress={create} disabled={!nameEn.trim() || !nameAr.trim() || !slug.trim()} />
    </Card>
  );
}

function RestaurantEditor({ restaurant, onChanged }: { restaurant: Restaurant; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const r = restaurant;
  const [nameEn, setNameEn] = useState(r.name);
  const [nameAr, setNameAr] = useState(r.name_ar);
  const [kind, setKind] = useState<PlaceKind>(r.kind ?? 'restaurant');
  const [tagline, setTagline] = useState(r.tagline ?? '');
  const [address, setAddress] = useState(r.address ?? '');
  const [where, setWhere] = useState(r.lat != null && r.lng != null ? `${r.lat}, ${r.lng}` : '');
  const [items, setItems] = useState<MenuItem[]>([]);
  const [busy, setBusy] = useState(false);

  const loadMenu = useCallback(async () => setItems(await getMenu(r.id)), [r.id]);
  useEffect(() => { loadMenu(); }, [loadMenu]);
  // Today in Beirut, from the server (daily dishes are "on" for this date only).
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => { supabase.rpc('beirut_today').then(({ data }) => setToday(data ? String(data) : null)); }, []);
  const daily = items.filter((i) => i.daily);
  const sections = useMemo(() => groupMenu(items), [items]);

  const update = async (patch: Partial<Restaurant>) => {
    const { error } = await supabase.from('restaurants').update(patch).eq('id', r.id);
    if (error) say(error.message);
    onChanged();
    return !error;
  };

  const saveDetails = async () => {
    const pos = where.trim() ? await resolveLatLng(where.trim()) : null;
    if (where.trim() && !pos) return say(t('restaurants.admin.location'));
    if (pos) setWhere(`${pos.lat}, ${pos.lng}`);
    const ok = await update({ kind, name: nameEn.trim(), name_ar: nameAr.trim(), tagline: tagline.trim() || null, address: address.trim() || null, lat: pos?.lat ?? null, lng: pos?.lng ?? null, ...(pos ? {} : { is_active: false }) });
    if (ok) say(t('restaurants.admin.saved'));
  };

  const hereNow = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return;
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    setWhere(`${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`);
  };

  const changeLogo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
    if (res.canceled) return;
    const a = res.assets[0];
    const type = a.mimeType ?? 'image/jpeg';
    const ext = type.split('/')[1] ?? 'jpg';
    setBusy(true);
    try {
      const body = await (await fetch(a.uri)).arrayBuffer();
      const path = `${r.slug}/logo-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('restaurants').upload(path, body, { contentType: type, upsert: false });
      if (error) throw error;
      await update({ logo_path: path });
    } catch (e) {
      say(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const changeMenuImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (res.canceled) return;
    const a = res.assets[0];
    const type = a.mimeType ?? 'image/jpeg';
    setBusy(true);
    try {
      const body = await (await fetch(a.uri)).arrayBuffer();
      const path = `${r.slug}/menu-${Date.now()}.${type.split('/')[1] ?? 'jpg'}`;
      const { error } = await supabase.storage.from('restaurants').upload(path, body, { contentType: type, upsert: false });
      if (error) throw error;
      await update({ menu_image_path: path });
    } catch (e) {
      say(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const logo = logoUrl(r);
  const hasLocation = r.lat != null && r.lng != null;

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-16">
      <Card className="gap-1">
        <Row className="mb-3 items-center gap-4">
          <View className="h-24 w-24 overflow-hidden rounded-2xl bg-cream">
            {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} /> : null}
          </View>
          <View className="flex-1 gap-2">
            <Button title={t('restaurants.admin.logo')} variant="outline" onPress={changeLogo} loading={busy} />
            <Button title={t('restaurants.admin.menuImage')} variant="outline" onPress={changeMenuImage} loading={busy} />
            <Row className="items-center justify-between">
              <Text className="flex-1 font-bold text-navy">{t('restaurants.admin.visible')}</Text>
              <Switch value={r.is_active} disabled={!hasLocation} onValueChange={(v) => { update({ is_active: v }); }} />
            </Row>
            {!hasLocation ? <Text className="text-xs text-danger">{t('restaurants.admin.needsLocation')}</Text> : null}
          </View>
        </Row>
        <KindPicker value={kind} onChange={setKind} />
        <Field label={t('restaurants.admin.nameEn')} value={nameEn} onChangeText={setNameEn} />
        <Field label={t('restaurants.admin.nameAr')} value={nameAr} onChangeText={setNameAr} />
        <Field label={t('restaurants.admin.tagline')} value={tagline} onChangeText={setTagline} />
        <Field label={t('restaurants.admin.address')} value={address} onChangeText={setAddress} />
        <Field label={t('restaurants.admin.location')} value={where} onChangeText={setWhere} autoCapitalize="none" />
        <Pressable onPress={hereNow} className="mb-3">
          <Text className="font-bold text-brand-ink">📍 {t('restaurants.admin.hereNow')}</Text>
        </Pressable>
        <Button title={t('common.save')} onPress={saveDetails} disabled={!nameEn.trim() || !nameAr.trim()} />
      </Card>

      <PosterManager restaurantId={r.id} slug={r.slug} />

      <StaffCard restaurantId={r.id} />

      <Text className="text-xl font-black text-navy">{t('restaurants.admin.menu')}</Text>
      {daily.length ? (
        <Card className="gap-1 bg-brand-light">
          <Text className="font-black text-navy">🍲 {t('restaurants.admin.dailyCount', { on: daily.filter((i) => i.available_on === today || i.next_available_on === today).length, all: daily.length })}</Text>
          <Text className="text-sm text-navy-soft">{t('restaurants.admin.dailyHint')}</Text>
        </Card>
      ) : null}
      {sections.map((s) => (
        <View key={s.key} className="gap-2">
          <Text className="text-lg font-black text-navy">{lang !== 'ar' && s.items[0].category_en ? s.items[0].category_en : s.key}</Text>
          {s.items.map((it) => (
            <ItemRow key={it.id} item={it} today={today} onChanged={loadMenu} />
          ))}
        </View>
      ))}
      <ItemForm restaurantId={r.id} today={today} nextSort={(items.at(-1)?.sort ?? 0) + 1} onSaved={loadMenu} />
    </ScrollView>
  );
}

function ItemRow({ item, today, onChanged }: { item: MenuItem; today: string | null; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const [editing, setEditing] = useState(false);
  const onToday = !!item.daily && !!today && (item.available_on === today || item.next_available_on === today);

  const toggle = async (v: boolean) => {
    const { error } = item.daily
      ? await supabase.rpc('set_dish_today', { p_item: item.id, p_on: v })
      : await supabase.from('menu_items').update({ is_available: v }).eq('id', item.id);
    if (error) say(error.message);
    onChanged();
  };

  if (editing) {
    return <ItemForm item={item} today={today} restaurantId={item.restaurant_id} nextSort={item.sort} onSaved={() => { setEditing(false); onChanged(); }} onCancel={() => setEditing(false)} />;
  }

  return (
    <Card>
      <Row className="items-center gap-3">
        {item.image_path ? <Image source={{ uri: itemImageUrl(item)! }} style={{ width: 48, height: 48, borderRadius: 10 }} /> : null}
        <Pressable className="flex-1" onPress={() => setEditing(true)}>
          <Text className="font-bold text-navy">{item.name}{item.name_en ? `  ·  ${item.name_en}` : ''}</Text>
          {item.description ? <Text className="text-sm text-gray-500">{item.description}</Text> : null}
          <Text className="font-black text-brand-ink">{formatLbp(item.price_lbp, lang)}  ✏️</Text>
        </Pressable>
        <View className="items-center">
          <Switch value={item.daily ? onToday : item.is_available} onValueChange={toggle} />
          <Text className="text-xs text-gray-500">
            {item.daily
              ? onToday ? t('restaurants.admin.onToday') : t('restaurants.admin.offToday')
              : item.is_available ? t('restaurants.admin.available') : t('restaurants.soldOut')}
          </Text>
        </View>
      </Row>
    </Card>
  );
}

function ItemForm({ item, today, restaurantId, nextSort, onSaved, onCancel }: { item?: MenuItem; today: string | null; restaurantId: string; nextSort: number; onSaved: () => void; onCancel?: () => void }) {
  const { t } = useI18n();
  const [daily, setDaily] = useState(!!item?.daily);
  const [category, setCategory] = useState(item?.category ?? '');
  const [categoryEn, setCategoryEn] = useState(item?.category_en ?? '');
  const [name, setName] = useState(item?.name ?? '');
  const [nameEn, setNameEn] = useState(item?.name_en ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [price, setPrice] = useState(item ? String(item.price_lbp) : '');

  const save = async () => {
    const row = {
      restaurant_id: restaurantId,
      category: category.trim(),
      category_en: categoryEn.trim() || null,
      name: name.trim(),
      name_en: nameEn.trim() || null,
      description: description.trim() || null,
      price_lbp: Number(digits(price)),
      daily,
    };
    const { error } = item
      ? await supabase.from('menu_items').update(row).eq('id', item.id)
      // A new daily dish goes straight onto today's menu.
      : await supabase.from('menu_items').insert({ ...row, sort: nextSort, available_on: daily ? today : null });
    if (error) return say(error.message);
    if (!item) { setName(''); setNameEn(''); setDescription(''); setPrice(''); }
    onSaved();
  };

  const [busy, setBusy] = useState(false);
  const changePhoto = async () => {
    if (!item) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (res.canceled) return;
    const a = res.assets[0];
    const type = a.mimeType ?? 'image/jpeg';
    setBusy(true);
    try {
      const body = await (await fetch(a.uri)).arrayBuffer();
      const path = `items/${item.restaurant_id}/${item.id}-${Date.now()}.${type.split('/')[1] ?? 'jpg'}`;
      const { error } = await supabase.storage.from('restaurants').upload(path, body, { contentType: type, upsert: false });
      if (error) throw error;
      const { error: e2 } = await supabase.from('menu_items').update({ image_path: path }).eq('id', item.id);
      if (e2) throw e2;
      onSaved();
    } catch (e) {
      say(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    confirmThen(`${t('restaurants.admin.delete')}: ${item?.name}?`, async () => {
      const { error } = await supabase.from('menu_items').delete().eq('id', item!.id);
      if (error) say(error.message);
      onSaved();
    });

  return (
    <Card className={item ? 'border-2 border-brand' : ''}>
      {!item ? <Text className="mb-3 text-lg font-black text-navy">{t('restaurants.admin.newItem')}</Text> : null}
      <Row className="flex-wrap gap-x-3">
        <View className="min-w-[160px] flex-1"><Field label={t('restaurants.admin.category')} value={category} onChangeText={setCategory} /></View>
        <View className="min-w-[160px] flex-1"><Field label={t('restaurants.admin.categoryEn')} value={categoryEn} onChangeText={setCategoryEn} /></View>
      </Row>
      <Row className="flex-wrap gap-x-3">
        <View className="min-w-[160px] flex-1"><Field label={t('restaurants.admin.itemAr')} value={name} onChangeText={setName} /></View>
        <View className="min-w-[160px] flex-1"><Field label={t('restaurants.admin.itemEn')} value={nameEn} onChangeText={setNameEn} /></View>
      </Row>
      <Field label={t('restaurants.admin.description')} value={description} onChangeText={setDescription} />
      <Field label={t('restaurants.admin.price')} value={price} onChangeText={(v) => setPrice(digits(v))} keyboardType="numeric" />
      <Row className="mb-3 items-center justify-between">
        <View className="flex-1">
          <Text className="font-bold text-navy">🍲 {t('restaurants.admin.dailyDish')}</Text>
          <Text className="text-xs text-gray-500">{t('restaurants.admin.dailyDishHint')}</Text>
        </View>
        <Switch value={daily} onValueChange={setDaily} />
      </Row>
      <Row className="gap-2">
        <Button className="flex-1" title={t('common.save')} onPress={save} disabled={!category.trim() || !name.trim() || !digits(price)} />
        {onCancel ? <Button className="flex-1" title={t('common.close')} variant="outline" onPress={onCancel} /> : null}
      </Row>
      {item ? <Button className="mt-3" title={t('restaurants.admin.photo')} variant="outline" onPress={changePhoto} loading={busy} /> : null}
      {item ? (
        <Pressable onPress={remove} className="mt-3">
          <Text className="text-center font-bold text-danger">{t('restaurants.admin.delete')}</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

/** Who runs this restaurant in the SAREE3 app (accept / reject orders, sold out, open / closed). */
function StaffCard({ restaurantId }: { restaurantId: string }) {
  const { t } = useI18n();
  const [staff, setStaff] = useState<{ profile_id: string; full_name: string | null; email: string | null; phone_number: string | null }[]>([]);
  const [login, setLogin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('restaurant_staff_list', { p_restaurant: restaurantId });
    setStaff((data as typeof staff) ?? []);
  }, [restaurantId]);
  useEffect(() => { load(); setMsg(null); setLogin(''); }, [load]);

  const link = async () => {
    setBusy(true);
    setMsg(null);
    const { data, error } = await supabase.rpc('admin_link_restaurant_staff', { p_restaurant: restaurantId, p_login: login.trim() });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: t(error.message.includes('ACCOUNT_NOT_FOUND') ? 'kitchen.admin.notFound' : 'errors.GENERIC') });
    setMsg({ ok: true, text: t('kitchen.admin.linked', { name: (data as { full_name?: string })?.full_name ?? login }) });
    setLogin('');
    load();
  };

  const unlink = async (profileId: string) => {
    await supabase.from('restaurant_staff').delete().eq('restaurant_id', restaurantId).eq('profile_id', profileId);
    load();
  };

  return (
    <Card className="gap-2">
      <Text className="text-lg font-black text-navy">🍳 {t('kitchen.admin.title')}</Text>
      <Text className="text-sm text-navy-soft">{t('kitchen.admin.hint')}</Text>
      {staff.map((p) => (
        <Row key={p.profile_id} className="items-center justify-between gap-2">
          <View className="flex-1">
            <Text className="font-bold text-navy">{p.full_name || '—'}</Text>
            <Text className="text-xs text-gray-500">{[p.email, p.phone_number].filter(Boolean).join(' · ')}</Text>
          </View>
          <Pressable onPress={() => unlink(p.profile_id)}>
            <Text className="font-bold text-danger">{t('kitchen.admin.remove')}</Text>
          </Pressable>
        </Row>
      ))}
      {!staff.length ? <Text className="text-sm text-gray-500">{t('kitchen.admin.none')}</Text> : null}
      <Field label={t('kitchen.admin.login')} value={login} onChangeText={setLogin} autoCapitalize="none" />
      <Button title={t('kitchen.admin.link')} loading={busy} disabled={login.trim().length < 5} onPress={link} />
      {msg ? <Text className={`text-sm font-semibold ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</Text> : null}
    </Card>
  );
}
