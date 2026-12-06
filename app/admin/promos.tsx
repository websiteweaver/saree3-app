import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { PageHeader } from '@/components/admin';
import { Button, Card, Chip, Field, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { PromoCode } from '@/types/db';

export default function AdminPromos() {
  const { t, lang } = useI18n();
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [code, setCode] = useState('');
  const [type, setType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [value, setValue] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [description, setDescription] = useState('');
  const [announce, setAnnounce] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from('promo_codes').select('*').order('created_at', { ascending: false });
    setPromos((data as PromoCode[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    const { error } = await supabase.from('promo_codes').insert({
      code: code.trim().toUpperCase(),
      discount_type: type,
      discount_value: Number(value),
      max_uses: maxUses ? Number(maxUses) : null,
      valid_until: validUntil ? new Date(validUntil).toISOString() : null,
      description: description || null,
      announce,
    });
    if (error && typeof window !== 'undefined') window.alert(error.message);
    setCode(''); setValue(''); setMaxUses(''); setValidUntil(''); setDescription(''); setAnnounce(false);
    load();
  };

  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.promos')} />
      <ScrollView contentContainerClassName="gap-4 p-4">
        <Card>
          <Text className="mb-3 text-lg font-black text-navy">{t('admin.newPromo')}</Text>
          <Row className="flex-wrap gap-x-4">
            <View className="min-w-[180px] flex-1"><Field label="Code" value={code} onChangeText={setCode} autoCapitalize="characters" placeholder="SAREE3" /></View>
            <View className="min-w-[180px] flex-1"><Field label={type === 'PERCENT' ? '% off delivery' : 'LBP off delivery'} value={value} onChangeText={setValue} keyboardType="numeric" /></View>
            <View className="min-w-[140px] flex-1"><Field label="Max uses" value={maxUses} onChangeText={setMaxUses} keyboardType="numeric" /></View>
            <View className="min-w-[180px] flex-1"><Field label="Valid until (YYYY-MM-DD)" value={validUntil} onChangeText={setValidUntil} /></View>
          </Row>
          <Field label="Description" value={description} onChangeText={setDescription} />
          <Row className="mb-3 gap-2">
            <Chip label="%" active={type === 'PERCENT'} onPress={() => setType('PERCENT')} />
            <Chip label="LBP" active={type === 'FIXED'} onPress={() => setType('FIXED')} />
          </Row>
          <Row className="mb-3 items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="font-semibold text-navy">{t('admin.promoAnnounce')}</Text>
              <Text className="text-xs text-gray-500">{t('admin.promoAnnounceHint')}</Text>
            </View>
            <Switch value={announce} onValueChange={setAnnounce} />
          </Row>
          <Button title={t('common.save')} onPress={create} disabled={!code || !value} />
        </Card>

        {promos.map((p) => (
          <Row key={p.code} className="justify-between rounded-2xl bg-white p-4">
            <View className="flex-1">
              <Text className="text-lg font-black text-navy">{p.code}</Text>
              <Text className="text-sm text-gray-500">
                {p.discount_type === 'PERCENT' ? `${p.discount_value}%` : formatLbp(p.discount_value, lang)} · {p.used_count}/{p.max_uses ?? '∞'}
                {p.valid_until ? ` · ⏳ ${p.valid_until.slice(0, 10)}` : ''} {p.description ? ` · ${p.description}` : ''}
              </Text>
            </View>
            <Switch value={p.is_active} onValueChange={async (v) => { await supabase.from('promo_codes').update({ is_active: v }).eq('code', p.code); load(); }} />
          </Row>
        ))}
      </ScrollView>
    </View>
  );
}
