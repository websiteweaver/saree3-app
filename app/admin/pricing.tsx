import { useEffect, useState } from 'react';
import { ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { PageHeader } from '@/components/admin';
import { Button, Card, Field, Row } from '@/components/ui';
import { formatLbp } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useI18n } from '@/providers/LanguageProvider';
import type { AppSettings, Zone } from '@/types/db';

const NUMERIC_FIELDS: { key: keyof AppSettings; label: string }[] = [
  // Fees in dollars; the app works out the L.L from the rate below.
  { key: 'beirut_flat_usd', label: 'Beirut zone flat fee ($)' },
  { key: 'greater_beirut_flat_usd', label: 'Greater Beirut flat fee ($)' },
  { key: 'outside_base_usd', label: 'Outside base fee ($)' },
  { key: 'outside_free_km', label: 'Km included in base' },
  { key: 'per_km_near_usd', label: 'Per km — near band ($)' },
  { key: 'near_km_band', label: 'Near band length (km)' },
  { key: 'per_km_far_usd', label: 'Per km — after band ($)' },
  { key: 'road_factor', label: 'Road distance factor' },
  { key: 'urgent_surcharge_usd', label: 'Urgent moto ride extra ($, 0 = same as delivery)' },
  { key: 'store_order_surcharge_usd', label: 'Store order surcharge ($)' },
  { key: 'night_surcharge_pct', label: 'Night surcharge 00:00–06:00 (%)' },
  { key: 'round_to_usd', label: 'Round fees up to ($)' },
  { key: 'usd_rate_lbp', label: 'Dollar rate (L.L for $1)' },
  { key: 'driver_share_pct', label: 'Driver share (%) — used when pay by the hour is off' },
  { key: 'driver_hourly_usd', label: 'Captain pay per hour ($) — used when pay by the hour is on' },
  { key: 'default_credit_limit_lbp', label: 'Default driver credit limit (LBP)' },
  { key: 'offer_timeout_seconds', label: 'Offer timeout (seconds)' },
  { key: 'auto_block_min_rating', label: 'Auto-block below rating' },
  { key: 'auto_block_min_ratings', label: '…after this many ratings' },
];

export default function AdminPricing() {
  const { t, lang } = useI18n();
  const { refresh } = useAuth();
  const [s, setS] = useState<AppSettings | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    supabase.from('app_settings').select('*').eq('id', 1).single().then(({ data }) => setS(data as AppSettings));
    supabase.from('zones').select('*').order('region').order('name_en').then(({ data }) => setZones((data as Zone[]) ?? []));
  }, []);

  if (!s) return null;

  const save = async () => {
    setSaving(true);
    await supabase.from('app_settings').update({ ...s, updated_at: new Date().toISOString() }).eq('id', 1);
    await refresh();
    setSaving(false);
  };

  const saveZone = async (z: Zone) => {
    await supabase.from('zones').update({ flat_price_usd: z.flat_price_usd, radius_km: z.radius_km, is_active: z.is_active }).eq('id', z.id);
  };

  const toggle = (key: 'first_order_free' | 'second_order_free' | 'announce_new_stores' | 'announce_offers' | 'require_proof_of_delivery' | 'wa_notify_recipients' | 'points_enabled' | 'driver_pay_hourly', label: string) => (
    <Row className="justify-between py-2">
      <Text className="font-semibold text-navy">{label}</Text>
      <Switch value={s[key] !== false} onValueChange={(v) => setS({ ...s, [key]: v })} />
    </Row>
  );

  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.pricing')} right={<Button title={t('common.save')} onPress={save} loading={saving} className="h-11" />} />
      <ScrollView contentContainerClassName="gap-4 p-4">
        <Card>
          <Text className="mb-3 text-lg font-black text-navy">Rules</Text>
          <Row className="flex-wrap gap-x-4">
            {NUMERIC_FIELDS.map((f) => (
              <View key={f.key} className="min-w-[220px] flex-1">
                <Field label={f.label} keyboardType="decimal-pad" value={drafts[f.key] ?? String(s[f.key] ?? '')}
                  onChangeText={(v) => {
                    // Keep what's typed ("0." on the way to "0.25"); store the number.
                    const clean = v.replace(/[^\d.]/g, '');
                    setDrafts({ ...drafts, [f.key]: clean });
                    setS({ ...s, [f.key]: clean === '' ? null : Number(clean) });
                  }} />
              </View>
            ))}
          </Row>
          {toggle('first_order_free', '🎁 1st order free delivery (new customers)')}
          {toggle('second_order_free', '🎁 2nd order free delivery')}
          {toggle('announce_new_stores', '🔔 Notify customers when a new store goes live')}
          {toggle('announce_offers', '🔔 Notify customers about new offers')}
          {toggle('require_proof_of_delivery', '📸 Require proof of delivery photo')}
          {toggle('driver_pay_hourly', '⏱️ Pay captains by the hour (instead of a share of each delivery)')}
          {toggle('points_enabled', '⭐ Points (earn on delivery, spend for $ off)')}
          <Row className="flex-wrap gap-x-4">
            <View className="min-w-[220px] flex-1">
              <Field label="Points earned per $1 of delivery" keyboardType="numeric" value={String(s.points_per_usd ?? 10)}
                onChangeText={(v) => setS({ ...s, points_per_usd: Number(v.replace(/\D/g, '')) })} />
            </View>
            <View className="min-w-[220px] flex-1">
              <Field label="Points for $1 off delivery" keyboardType="numeric" value={String(s.points_per_usd_off ?? 100)}
                onChangeText={(v) => setS({ ...s, points_per_usd_off: Math.max(1, Number(v.replace(/\D/g, '')) || 1) })} />
            </View>
          </Row>
          <Row className="flex-wrap gap-x-4">
            <View className="min-w-[220px] flex-1"><Field label="Whish number" value={s.whish_number} onChangeText={(v) => setS({ ...s, whish_number: v })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="OMT number" value={s.omt_number} onChangeText={(v) => setS({ ...s, omt_number: v })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="In-app WhatsApp button = agent (961…)" value={s.support_whatsapp} onChangeText={(v) => setS({ ...s, support_whatsapp: v })} /></View>
          </Row>
          <Text className="mb-2 mt-4 text-base font-black text-navy">💬 WhatsApp</Text>
          <Row className="flex-wrap gap-x-4">
            <View className="min-w-[220px] flex-1"><Field label="Main number (961…)" value={s.main_phone} onChangeText={(v) => setS({ ...s, main_phone: v })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="WhatsApp agent number, Cloud API (961…)" value={s.wa_agent_number} onChangeText={(v) => setS({ ...s, wa_agent_number: v })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="Person: customer support (961…)" value={s.human_support_whatsapp} onChangeText={(v) => setS({ ...s, human_support_whatsapp: v })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="Person: captains & shops dispatch (961…)" value={s.dispatch_whatsapp} onChangeText={(v) => setS({ ...s, dispatch_whatsapp: v })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="Offers per 24 h (Meta limit)" keyboardType="numeric" value={String(s.wa_daily_marketing_limit ?? '')} onChangeText={(v) => setS({ ...s, wa_daily_marketing_limit: Number(v.replace(/\D/g, '')) })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="Tracking page URL" value={s.tracking_base_url} onChangeText={(v) => setS({ ...s, tracking_base_url: v })} /></View>
            <View className="min-w-[220px] flex-1"><Field label="App download link" value={s.app_download_url} onChangeText={(v) => setS({ ...s, app_download_url: v })} /></View>
          </Row>
          {toggle('wa_notify_recipients', '📲 WhatsApp the recipient order updates')}
        </Card>

        <Card>
          <Text className="mb-1 text-lg font-black text-navy">Zones</Text>
          <Text className="mb-3 text-xs text-gray-500">
            Flat price overrides the per-km formula for trips touching that zone. Beirut → Beirut always uses {formatLbp(s.beirut_flat_lbp, lang)}.
          </Text>
          {zones.map((z, i) => (
            <Row key={z.id} className="flex-wrap items-center gap-3 border-b border-navy/5 py-2">
              <Text className="w-44 font-semibold text-navy">{lang === 'ar' ? z.name_ar : z.name_en}</Text>
              <Text className="w-32 text-xs text-gray-500">{z.region}</Text>
              <TextInput
                className="w-36 rounded-lg bg-cream px-2 py-1 text-navy"
                placeholder="flat $"
                keyboardType="decimal-pad"
                value={z.flat_price_usd != null ? String(z.flat_price_usd) : ''}
                onChangeText={(v) => setZones(zones.map((x, j) => (j === i ? { ...x, flat_price_usd: v ? Number(v.replace(/[^\d.]/g, '')) : null } : x)))}
                onBlur={() => saveZone(zones[i])}
              />
              <TextInput
                className="w-20 rounded-lg bg-cream px-2 py-1 text-navy"
                keyboardType="numeric"
                value={String(z.radius_km)}
                onChangeText={(v) => setZones(zones.map((x, j) => (j === i ? { ...x, radius_km: Number(v) || 0 } : x)))}
                onBlur={() => saveZone(zones[i])}
              />
              <Text className="text-xs text-gray-400">km</Text>
              <Switch value={z.is_active} onValueChange={(v) => { const nz = { ...z, is_active: v }; setZones(zones.map((x, j) => (j === i ? nz : x))); saveZone(nz); }} />
            </Row>
          ))}
        </Card>
      </ScrollView>
    </View>
  );
}
