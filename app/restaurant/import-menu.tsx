import { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card } from '@/components/ui';
import { useMyRestaurants } from '@/lib/restaurantApp';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';

type Row = {
  category: string; category_en: string | null; name: string; name_en: string | null;
  description: string | null; description_en: string | null;
  price: string; currency: 'USD' | 'LBP';
};
type PickedFile = { mime: string; data: string };

/** Read a File (web) as base64. */
const fileToB64 = (f: File) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).replace(/^data:[^,]+,/, ''));
  r.onerror = () => no(r.error);
  r.readAsDataURL(f);
});

/** Restaurant: send menu photos / a PDF, review what we read, publish it to the menu. */
export default function ImportMenu() {
  const { t, textStart, row } = useI18n();
  const router = useRouter();
  const { session, settings } = useAuth();
  const { places } = useMyRestaurants(session?.user.id);
  const place = places[0] ?? null;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [msg, setMsg] = useState('');
  const rate = Math.max(1, Math.round(settings?.usd_rate_lbp ?? 89500));

  const read = async (files: PickedFile[]) => {
    if (!files.length) return;
    setBusy(true); setMsg(''); setRows(null);
    try {
      const { data, error } = await supabase.functions.invoke('import-menu', { body: { files } });
      if (error || !data?.items) {
        let code = '';
        try { code = (await (error as any)?.context?.json?.())?.error ?? ''; } catch { /* ignore */ }
        setMsg(code === 'too_big' ? t('kitchen.import.tooBig') : t('kitchen.import.failed'));
        return;
      }
      const items = (data.items as any[]).map((i) => ({ ...i, price: i.price == null ? '' : String(i.price) })) as Row[];
      setRows(items);
      if (!items.length) setMsg(t('kitchen.import.empty'));
    } catch {
      setMsg(t('kitchen.import.failed'));
    } finally {
      setBusy(false);
    }
  };

  const pickPhotos = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 8, quality: 0.6, base64: true });
    if (res.canceled) return;
    await read(res.assets.filter((a) => a.base64).map((a) => ({ mime: a.mimeType ?? 'image/jpeg', data: a.base64! })));
  };

  // Web only: a PDF (or photos) from the computer.
  const pickWeb = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.multiple = true; input.accept = 'application/pdf,image/*';
    input.onchange = async () => {
      const list = Array.from(input.files ?? []).slice(0, 8);
      await read(await Promise.all(list.map(async (f) => ({ mime: f.type || 'application/pdf', data: await fileToB64(f) }))));
    };
    input.click();
  };

  const patch = (i: number, p: Partial<Row>) => setRows((r) => r && r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const priced = (rows ?? []).filter((r) => r.name.trim() && Number(r.price.replace(/[^\d.]/g, '')) > 0);

  const publish = async () => {
    if (!place || !priced.length) return;
    setPublishing(true); setMsg('');
    const inserts = priced.map((r, k) => {
      const n = Number(r.price.replace(/[^\d.]/g, ''));
      const usd = r.currency === 'USD';
      return {
        restaurant_id: place.id,
        category: r.category.trim() || 'Menu',
        category_en: r.category_en,
        name: r.name.trim(),
        name_en: r.name_en,
        description: r.description,
        description_en: r.description_en,
        // Dollar prices keep the exact rate (so $1 shows as $1, not $1.01).
        price_lbp: usd ? Math.round(n * rate) : Math.round(n),
        price_usd: usd ? n : null,
        sort: 9000 + k,
      };
    });
    const { error } = await supabase.from('menu_items').insert(inserts);
    setPublishing(false);
    if (error) { setMsg(error.message); return; }
    const skipped = (rows?.length ?? 0) - priced.length;
    setRows(null);
    setMsg(t('kitchen.import.published', { n: String(inserts.length) }) + (skipped > 0 ? ' ' + t('kitchen.import.skipped', { n: String(skipped) }) : ''));
    router.replace('/restaurant/menu');
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-cream">
      <ScrollView contentContainerClassName="gap-3 p-4 pb-24">
        <Text className={`text-2xl font-black text-navy ${textStart}`}>{t('kitchen.import.title')}</Text>
        <Text className={`text-sm text-gray-500 ${textStart}`}>{t('kitchen.import.hint')}</Text>
        <Button title={Platform.OS === 'web' ? t('kitchen.import.pickPdf') : t('kitchen.import.pickPhotos')} onPress={Platform.OS === 'web' ? pickWeb : pickPhotos} loading={busy} />
        {busy ? <Text className={`text-sm text-navy-soft ${textStart}`}>{t('kitchen.import.reading')}</Text> : null}
        {msg ? <Text className={`text-sm font-bold text-navy ${textStart}`}>{msg}</Text> : null}
        {rows && rows.length ? (
          <>
            <Text className={`font-bold text-navy ${textStart}`}>{t('kitchen.import.found', { n: String(rows.length) })}</Text>
            {rows.map((r, i) => {
              const bad = !(Number(r.price.replace(/[^\d.]/g, '')) > 0);
              return (
                <Card key={i} className="gap-2">
                  <TextInput value={r.name} onChangeText={(v) => patch(i, { name: v })} placeholder={t('kitchen.import.name')} className="rounded-xl bg-cream px-3 py-2 font-bold text-navy" />
                  <TextInput value={r.category} onChangeText={(v) => patch(i, { category: v })} placeholder={t('kitchen.import.section')} className="rounded-xl bg-cream px-3 py-2 text-navy" />
                  <View className={`${row} items-center gap-2`}>
                    <TextInput value={r.price} onChangeText={(v) => patch(i, { price: v })} keyboardType="decimal-pad" placeholder={t('kitchen.import.price')} className="flex-1 rounded-xl bg-cream px-3 py-2 text-navy" />
                    <Pressable onPress={() => patch(i, { currency: r.currency === 'USD' ? 'LBP' : 'USD' })} className="rounded-full bg-brand px-4 py-2">
                      <Text className="font-black text-navy">{r.currency === 'USD' ? '$' : 'L.L'}</Text>
                    </Pressable>
                    <Text className="text-xs font-bold text-danger" onPress={() => setRows((x) => x && x.filter((_, k) => k !== i))}>🗑 {t('kitchen.import.remove')}</Text>
                  </View>
                  {bad ? <Text className="text-xs text-danger">{t('kitchen.import.noPrice')}</Text> : null}
                </Card>
              );
            })}
            <Button title={publishing ? t('kitchen.import.publishing') : t('kitchen.import.publish', { n: String(priced.length) })} onPress={publish} loading={publishing} disabled={!priced.length} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
