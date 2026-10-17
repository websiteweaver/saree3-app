import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { Card, Chip, Row, StatusPill } from '@/components/ui';
import { formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { AdminAudit } from '@/types/db';

type Filter = 'ALL' | 'orders' | 'drivers';

const ACTION_TONE: Record<string, 'navy' | 'brand' | 'danger' | 'success'> = {
  ORDER_STATUS: 'brand',
  ORDER_FEE: 'navy',
  ORDER_PAYMENT: 'success',
  ORDER_DRIVER: 'navy',
  DRIVER_BLOCK: 'danger',
  DRIVER_APPROVAL: 'success',
  DRIVER_CREDIT: 'navy',
};

/** What each field looked like before and after, so a change is never a mystery. */
function Diff({ before, after }: { before: AdminAudit['before']; after: AdminAudit['after'] }) {
  const keys = Object.keys(after ?? {}).filter((k) => String((before ?? {})[k]) !== String((after ?? {})[k]));
  if (!keys.length) return null;
  return (
    <View className="mt-2 gap-0.5">
      {keys.map((k) => (
        <Text key={k} className="text-xs text-gray-500">
          {k}: <Text className="text-gray-400">{String((before ?? {})[k] ?? '—')}</Text> →{' '}
          <Text className="font-bold text-navy">{String((after ?? {})[k] ?? '—')}</Text>
        </Text>
      ))}
    </View>
  );
}

/**
 * Admin trail: every hand-made change to an order or a captain — who, what,
 * when, and why. Nothing the dispatcher or the cron jobs do lands here; those
 * are already written into the order's own timestamps.
 */
export default function Audit() {
  const { t, lang } = useI18n();
  const [rows, setRows] = useState<(AdminAudit & { actor?: { full_name: string } | null })[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<Filter>('ALL');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase.from('admin_audit').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter !== 'ALL') q = q.eq('entity', filter);
    const { data } = await q;
    const list = (data as AdminAudit[]) ?? [];
    setRows(list);
    const ids = Array.from(new Set(list.map((r) => r.actor_id).filter(Boolean))) as string[];
    if (ids.length) {
      const { data: people } = await supabase.from('profiles').select('id, full_name').in('id', ids);
      setNames(Object.fromEntries((people ?? []).map((p) => [p.id, p.full_name])));
    }
    setLoading(false);
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View className="flex-1 bg-cream">
      <View className="gap-3 p-5 pb-2">
        <Text className="text-2xl font-black text-navy">{t('admin.audit.title')}</Text>
        <Text className="text-sm text-gray-500">{t('admin.audit.subtitle')}</Text>
        <Row className="gap-2">
          {(['ALL', 'orders', 'drivers'] as Filter[]).map((f) => (
            <Chip key={f} label={t(`admin.audit.filters.${f}`)} active={filter === f} onPress={() => setFilter(f)} />
          ))}
        </Row>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => String(r.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        contentContainerClassName="p-4 gap-3"
        ListEmptyComponent={<Text className="mt-16 text-center text-gray-500">{t('admin.audit.empty')}</Text>}
        renderItem={({ item }) => (
          <Card>
            <Row className="items-center justify-between">
              <StatusPill label={t(`admin.audit.actions.${item.action}`)} tone={ACTION_TONE[item.action] ?? 'navy'} />
              <Text className="text-xs text-gray-400">{formatTime(item.created_at, lang)}</Text>
            </Row>
            <Text className="mt-2 font-bold text-navy">
              {names[item.actor_id ?? ''] ?? t('admin.audit.unknownActor')}
            </Text>
            <Text className="text-xs text-gray-400">
              {item.entity} · {item.entity_id.slice(0, 8).toUpperCase()}
            </Text>
            {item.reason ? (
              <Text className="mt-2 text-sm italic text-navy-soft">“{item.reason}”</Text>
            ) : (
              <Text className="mt-2 text-xs text-gray-400">{t('admin.audit.noReason')}</Text>
            )}
            <Diff before={item.before} after={item.after} />
          </Card>
        )}
      />
    </View>
  );
}
