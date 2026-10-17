import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppMap } from '@/components/AppMap';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import {
  ADDRESS_ICON,
  addressLine,
  deleteAddress,
  listAddresses,
  saveAddress,
  toggleFavourite,
  type AddressDraft,
} from '@/lib/addresses';
import { BEIRUT_CENTER, type LatLng } from '@/lib/geo';
import { coordsLabel, reverseGeocode } from '@/lib/geocode';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { ClientAddress } from '@/types/db';

const blank = (p?: LatLng): AddressDraft => ({
  title: '',
  kind: 'OTHER',
  address: '',
  lat: p?.latitude ?? BEIRUT_CENTER.latitude,
  lng: p?.longitude ?? BEIRUT_CENTER.longitude,
  building: '',
  floor: '',
  apartment: '',
  landmark: '',
  instructions: '',
  recipient_name: '',
  recipient_phone: '',
  is_favourite: false,
});

/**
 * "My places": save Home, the office, mum's building once — with the floor,
 * the flat and the landmark — and never pin them again.
 */
export default function Addresses() {
  const { t, lang, row } = useI18n();
  const { session } = useAuth();
  // Opened from the map with a pin already chosen: /client/addresses?lat=..&lng=..&addr=..
  const params = useLocalSearchParams<{ lat?: string; lng?: string; addr?: string; pick?: string }>();
  const [list, setList] = useState<ClientAddress[]>([]);
  const [editing, setEditing] = useState<{ id?: string; draft: AddressDraft } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setList(await listAddresses(session.user.id));
  }, [session]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // A pin handed over from the map starts a new address straight away.
  useEffect(() => {
    const lat = Number(params.lat);
    const lng = Number(params.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setEditing({ draft: { ...blank({ latitude: lat, longitude: lng }), address: params.addr ?? '' } });
  }, [params.lat, params.lng, params.addr]);

  const set = (patch: Partial<AddressDraft>) =>
    setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...patch } } : e));

  const onSave = async () => {
    if (!session || !editing) return;
    const draft = editing.draft;
    if (!draft.title.trim() || !draft.address.trim()) return;
    setSaving(true);
    const { error } = await saveAddress(session.user.id, draft, editing.id);
    setSaving(false);
    if (error) return;
    setEditing(null);
    load();
  };

  const onDelete = (a: ClientAddress) => {
    const go = async () => {
      if (!session) return;
      await deleteAddress(a.id, session.user.id);
      load();
    };
    if (Platform.OS === 'web') {
      go();
      return;
    }
    Alert.alert(a.title, t('addresses.deleteConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('addresses.delete'), style: 'destructive', onPress: go },
    ]);
  };

  // Chosen from another screen ("pick" mode): hand the address back.
  const choose = (a: ClientAddress) => {
    if (params.pick) {
      router.back();
      router.setParams?.({});
      return;
    }
    setEditing({ id: a.id, draft: { ...a } });
  };

  if (editing) {
    const d = editing.draft;
    return (
      <SafeAreaView className="flex-1 bg-cream">
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
          <Row className="justify-between px-4 py-2">
            <Pressable onPress={() => setEditing(null)} className="p-2">
              <Text className="text-lg font-bold text-navy">{t('common.back')}</Text>
            </Pressable>
            <Text className="text-lg font-black text-navy">
              {editing.id ? t('addresses.edit') : t('addresses.new')}
            </Text>
            <View className="w-12" />
          </Row>

          <ScrollView contentContainerClassName="p-4 gap-4 pb-28" keyboardShouldPersistTaps="handled">
            <Card className="gap-2 p-0 overflow-hidden">
              <View className="h-40">
                <AppMap
                  className="flex-1"
                  initialRegion={{ latitude: d.lat, longitude: d.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
                  markers={[{ id: 'pin', coordinate: { latitude: d.lat, longitude: d.lng }, kind: 'pickup' }]}
                  onRegionChangeComplete={async (c) => {
                    set({ lat: c.latitude, lng: c.longitude });
                    if (!d.address.trim()) set({ address: await reverseGeocode(c) });
                  }}
                />
              </View>
              <Text className="px-4 pb-3 text-xs text-gray-500">{t('addresses.moveMapHint')}</Text>
            </Card>

            <Card>
              <Field label={t('addresses.title')} value={d.title} onChangeText={(v) => set({ title: v })} placeholder={t('addresses.titlePlaceholder')} />
              <Row className="mb-3 gap-2">
                {(['HOME', 'WORK', 'OTHER'] as const).map((k) => (
                  <Chip key={k} label={`${ADDRESS_ICON[k]} ${t(`addresses.kinds.${k}`)}`} active={d.kind === k} onPress={() => set({ kind: k })} />
                ))}
              </Row>
              <Field
                label={t('addresses.street')}
                value={d.address}
                onChangeText={(v) => set({ address: v })}
                placeholder={coordsLabel({ latitude: d.lat, longitude: d.lng })}
              />
              <Row className="gap-2">
                <View className="flex-1"><Field label={t('addresses.building')} value={d.building ?? ''} onChangeText={(v) => set({ building: v })} /></View>
                <View className="w-24"><Field label={t('addresses.floor')} value={d.floor ?? ''} onChangeText={(v) => set({ floor: v })} /></View>
                <View className="w-24"><Field label={t('addresses.apartment')} value={d.apartment ?? ''} onChangeText={(v) => set({ apartment: v })} /></View>
              </Row>
              <Field label={t('addresses.landmark')} value={d.landmark ?? ''} onChangeText={(v) => set({ landmark: v })} placeholder={t('addresses.landmarkPlaceholder')} />
              <Field label={t('addresses.instructions')} value={d.instructions ?? ''} onChangeText={(v) => set({ instructions: v })} multiline placeholder={t('addresses.instructionsPlaceholder')} />
            </Card>

            <Card>
              <Text className="mb-2 text-base font-bold text-navy">{t('addresses.whoReceives')}</Text>
              <Field label={t('client.recipientName')} value={d.recipient_name ?? ''} onChangeText={(v) => set({ recipient_name: v })} />
              <Field label={t('client.recipientPhone')} value={d.recipient_phone ?? ''} onChangeText={(v) => set({ recipient_phone: v })} keyboardType="phone-pad" placeholder="70 123 456" />
              <Text className="text-xs text-gray-500">{t('addresses.whoReceivesHint')}</Text>
            </Card>

            <Button
              title={t('common.save')}
              onPress={onSave}
              loading={saving}
              disabled={!d.title.trim() || !d.address.trim()}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-cream">
      <Row className="items-center justify-between px-5 pb-2 pt-4">
        <Text className="text-2xl font-black text-navy">{t('addresses.title2')}</Text>
        <Button title={t('addresses.add')} variant="navy" className="h-10 px-4" onPress={() => setEditing({ draft: blank() })} />
      </Row>

      <ScrollView contentContainerClassName="gap-3 p-4">
        {!list.length ? (
          <Card>
            <Text className="text-gray-600">{t('addresses.empty')}</Text>
          </Card>
        ) : null}

        {list.map((a) => (
          <Pressable key={a.id} onPress={() => choose(a)} className="rounded-3xl bg-white p-4">
            <Row className="items-center justify-between">
              <Text className="flex-1 text-base font-bold text-navy">
                {ADDRESS_ICON[a.kind]} {a.title}
              </Text>
              <Pressable onPress={() => toggleFavourite(a).then(load)} className="p-1">
                <Text className="text-lg">{a.is_favourite ? '⭐' : '☆'}</Text>
              </Pressable>
            </Row>
            <Text numberOfLines={2} className="mt-1 text-sm text-gray-500">{addressLine(a, lang)}</Text>
            {a.instructions ? <Text numberOfLines={1} className="mt-1 text-xs text-gray-400">💬 {a.instructions}</Text> : null}
            <Row className={`${row} mt-3 gap-2`}>
              <Button title={t('common.edit')} variant="ghost" className="h-9 px-3" onPress={() => setEditing({ id: a.id, draft: { ...a } })} />
              <Button title={t('addresses.delete')} variant="ghost" className="h-9 px-3" onPress={() => onDelete(a)} />
            </Row>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
