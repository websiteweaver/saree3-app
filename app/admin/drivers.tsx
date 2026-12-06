import { useCallback, useEffect, useState } from 'react';
import { prettyPhone } from '@/lib/phone';
import { ScrollView, Text, View } from 'react-native';
import { askNumber, PageHeader } from '@/components/admin';
import { Button, Chip, Row, StatusPill } from '@/components/ui';
import { Linking } from 'react-native';
import { callPhone } from '@/lib/deeplinks';
import { signedUrl } from '@/lib/uploads';
import { formatLbp, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Driver, Profile } from '@/types/db';

type Row_ = Driver & { profiles: Pick<Profile, 'full_name' | 'phone_number'> | null };
type Filter = 'ALL' | 'PENDING' | 'ONLINE' | 'BLOCKED' | 'OWING';

export default function AdminDrivers() {
  const { t, lang } = useI18n();
  const [drivers, setDrivers] = useState<Row_[]>([]);
  const [filter, setFilter] = useState<Filter>('ALL');

  const load = useCallback(async () => {
    const { data } = await supabase.from('drivers').select('*, profiles(full_name, phone_number)').order('last_seen_at', { ascending: false, nullsFirst: false });
    setDrivers((data as Row_[]) ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await fn();
    if (error && typeof window !== 'undefined') window.alert(error.message);
    load();
  };

  const visible = drivers.filter((d) =>
    filter === 'PENDING' ? !d.is_approved
      : filter === 'ONLINE' ? d.is_online
        : filter === 'BLOCKED' ? d.is_blocked
          : filter === 'OWING' ? d.wallet_balance_lbp < 0
            : true,
  );

  return (
    <View className="flex-1">
      <PageHeader title={t('admin.nav.drivers')} />
      <Row className="flex-wrap gap-2 p-3">
        {(['ALL', 'PENDING', 'ONLINE', 'BLOCKED', 'OWING'] as Filter[]).map((f) => (
          <Chip key={f} label={f} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </Row>
      <ScrollView contentContainerClassName="gap-3 p-4">
        {visible.map((d) => {
          const owed = Math.max(-d.wallet_balance_lbp, 0);
          return (
            <View key={d.id} className="rounded-2xl bg-white p-4">
              <Row className="flex-wrap justify-between gap-2">
                <View>
                  <Text className="text-lg font-black text-navy">{d.profiles?.full_name ?? '—'}</Text>
                  <Text className="text-sm text-gray-500">
                    {prettyPhone(d.profiles?.phone_number)} · {d.vehicle_type} {d.plate_number ?? ''} · ⭐ {d.rating_avg ?? '—'} ({d.rating_count})
                  </Text>
                  <Text className="text-xs text-gray-400">{d.current_zone_id ?? '—'} · {formatTime(d.last_seen_at, lang)}</Text>
                </View>
                <Row className="gap-2">
                  {!d.is_approved ? <StatusPill label="PENDING" tone="brand" /> : null}
                  {d.is_online ? <StatusPill label="ONLINE" tone="success" /> : null}
                  {d.is_blocked ? <StatusPill label={`BLOCKED · ${d.block_reason}`} tone="danger" /> : null}
                </Row>
              </Row>
              <Row className="mt-3 flex-wrap gap-4">
                <Text className={`font-bold ${d.wallet_balance_lbp < 0 ? 'text-danger' : 'text-success'}`}>
                  {d.wallet_balance_lbp < 0 ? t('driver.wallet.youOwe') : t('driver.wallet.owesYou')}: {formatLbp(Math.abs(d.wallet_balance_lbp), lang)}
                </Text>
                <Text className="text-navy">
                  {t('driver.wallet.creditLimit')}: {formatLbp(d.credit_limit_lbp, lang)} ({Math.round((owed / Math.max(d.credit_limit_lbp, 1)) * 100)}%)
                </Text>
              </Row>
              <Row className="mt-3 flex-wrap gap-2">
                {!d.is_approved ? (
                  <Button title={`✓ ${t('admin.approve')}`} className="h-10" onPress={() => act(() => supabase.rpc('admin_set_driver', { p_driver_id: d.id, p_approved: true, p_blocked: null, p_credit_limit_lbp: null }))} />
                ) : null}
                <Button
                  title={d.is_blocked ? t('admin.unblock') : t('admin.block')}
                  variant={d.is_blocked ? 'navy' : 'danger'}
                  className="h-10"
                  onPress={() => act(() => supabase.rpc('admin_set_driver', { p_driver_id: d.id, p_approved: null, p_blocked: !d.is_blocked, p_credit_limit_lbp: null }))}
                />
                <Button title={`💵 ${t('admin.wallet.paidUs')}`} variant="outline" className="h-10"
                  onPress={async () => {
                    const amount = await askNumber(`${t('admin.wallet.paidUs')} (ل.ل)`, String(owed || ''));
                    if (amount && amount > 0) act(() => supabase.rpc('admin_record_settlement', { p_driver_id: d.id, p_amount_lbp: amount, p_note: 'Captain paid SAREE3' }));
                  }} />
                <Button title={`💸 ${t('admin.wallet.wePaid')}`} variant="outline" className="h-10"
                  onPress={async () => {
                    const amount = await askNumber(`${t('admin.wallet.wePaid')} (ل.ل)`, String(Math.max(d.wallet_balance_lbp, 0) || ''));
                    if (amount && amount > 0) act(() => supabase.rpc('admin_record_settlement', { p_driver_id: d.id, p_amount_lbp: -amount, p_note: 'SAREE3 paid captain' }));
                  }} />
                <Button title={`✏️ ${t('admin.wallet.setBalance')}`} variant="outline" className="h-10"
                  onPress={async () => {
                    const target = await askNumber(`${t('admin.wallet.setBalance')} (ل.ل)\n${t('admin.wallet.setHint')}`, String(d.wallet_balance_lbp));
                    if (target != null && target !== d.wallet_balance_lbp)
                      act(() => supabase.rpc('admin_record_settlement', { p_driver_id: d.id, p_amount_lbp: target - d.wallet_balance_lbp, p_note: 'Admin set balance' }));
                  }} />
                <Button title={t('admin.creditLimit')} variant="outline" className="h-10"
                  onPress={async () => {
                    const limit = await askNumber(t('admin.creditLimit'), String(d.credit_limit_lbp));
                    if (limit != null) act(() => supabase.rpc('admin_set_driver', { p_driver_id: d.id, p_approved: null, p_blocked: null, p_credit_limit_lbp: limit }));
                  }} />
                {([['🪪 ID', d.id_document_path], ['📄 Licence', d.license_path], ['🏍️ Reg.', d.vehicle_registration_path]] as const).map(([label, path]) =>
                  path ? (
                    <Button key={label} title={label} variant="ghost" className="h-10"
                      onPress={async () => { const u = await signedUrl('driver-docs', path); if (u) Linking.openURL(u); }} />
                  ) : null,
                )}
                {d.profiles?.phone_number ? <Button title={t('common.call')} variant="ghost" className="h-10" onPress={() => callPhone(d.profiles!.phone_number!)} /> : null}
              </Row>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}
