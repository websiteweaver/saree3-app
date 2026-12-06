import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Card, Field, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

export type MophDrug = { code: number; brand: string; strength: string | null; presentation: string | null; form: string | null; price_lbp: number };
export type PickedDrug = MophDrug & { qty: number };

export const drugLabel = (d: MophDrug) => [d.brand, d.strength, d.presentation, d.form].filter(Boolean).join(' · ');

/** The order lines for the captain: "• PANADOL · 500mg · 24 · Tablet × 2 = 260,000 LBP (MoPH price)". */
export function pickedLines(picked: PickedDrug[], lang: string) {
  return picked.map((p) => `• ${drugLabel(p)} × ${p.qty} = ${formatLbp(p.price_lbp * p.qty, lang as any)}`).join('\n');
}

/**
 * On a pharmacy page: search the Ministry of Public Health price list and add drugs to the order
 * at the official price, so the customer doesn't need the pharmacy to answer first.
 */
export function MophPrices({ picked, onChange }: { picked: PickedDrug[]; onChange: (p: PickedDrug[]) => void }) {
  const { t, lang, textStart } = useI18n();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<MophDrug[]>([]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); return; }
    const h = setTimeout(() => {
      supabase.rpc('search_moph', { p_q: term }).then(({ data }) => setHits((data as MophDrug[]) ?? []));
    }, 300);
    return () => clearTimeout(h);
  }, [q]);

  const setQty = (d: MophDrug, by: number) => {
    const cur = picked.find((p) => p.code === d.code);
    const qty = (cur?.qty ?? 0) + by;
    onChange(qty <= 0 ? picked.filter((p) => p.code !== d.code)
      : cur ? picked.map((p) => (p.code === d.code ? { ...p, qty } : p)) : [...picked, { ...d, qty }]);
  };
  const total = picked.reduce((s, p) => s + p.price_lbp * p.qty, 0);

  const line = (d: MophDrug, qty: number) => (
    <Row key={d.code} className="items-center gap-2 border-b border-navy/10 py-2">
      <View className="flex-1">
        <Text className={`font-bold text-navy ${textStart}`}>{drugLabel(d)}</Text>
        <Text className={`font-black text-brand-ink ${textStart}`}>{formatLbp(d.price_lbp, lang)}</Text>
      </View>
      {qty ? (
        <Row className="items-center gap-2">
          <Pressable onPress={() => setQty(d, -1)} className="h-8 w-8 items-center justify-center rounded-full bg-cream" accessibilityLabel="−"><Text className="font-black text-navy">−</Text></Pressable>
          <Text className="font-black text-navy">{qty}</Text>
          <Pressable onPress={() => setQty(d, 1)} className="h-8 w-8 items-center justify-center rounded-full bg-brand" accessibilityLabel="+"><Text className="font-black text-white">+</Text></Pressable>
        </Row>
      ) : (
        <Pressable onPress={() => setQty(d, 1)} className="rounded-full bg-brand px-3 py-1.5" accessibilityRole="button"><Text className="font-black text-white">+ {t('moph.add')}</Text></Pressable>
      )}
    </Row>
  );

  return (
    <Card className="gap-2">
      <Text className={`text-lg font-black text-navy ${textStart}`}>💊 {t('moph.title')}</Text>
      <Text className={`text-xs text-gray-500 ${textStart}`}>{t('moph.sub')}</Text>
      <Field placeholder={t('moph.search')} value={q} onChangeText={setQ} autoCapitalize="characters" autoCorrect={false} />
      {hits.map((d) => line(d, picked.find((p) => p.code === d.code)?.qty ?? 0))}
      {q.trim().length >= 2 && !hits.length ? <Text className={`text-sm text-gray-500 ${textStart}`}>{t('moph.none')}</Text> : null}
      {picked.length ? (
        <View className="mt-1 gap-1 rounded-xl bg-cream p-3">
          <Text className={`font-black text-navy ${textStart}`}>{t('moph.picked')}</Text>
          {picked.map((p) => line(p, p.qty))}
          <Text className={`font-black text-navy ${textStart}`}>{t('moph.total', { total: formatLbp(total, lang) })}</Text>
        </View>
      ) : null}
    </Card>
  );
}
