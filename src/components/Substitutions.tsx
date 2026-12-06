import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { notify } from '@/lib/alert';
import { formatLbp } from '@/lib/format';
import { rpcErrorKey, supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';
import type { Order, OrderSubstitution } from '@/types/db';
import { Button, Card, Chip, Field, Row, useAndroidBottomInset } from './ui';

/** The order's swaps, kept live (both sides see each answer the moment it happens). */
function useSubstitutions(orderId: string) {
  const [rows, setRows] = useState<OrderSubstitution[]>([]);
  useEffect(() => {
    const load = () =>
      supabase.from('order_substitutions').select('*').eq('order_id', orderId).order('id')
        .then(({ data }) => setRows((data as OrderSubstitution[]) ?? []));
    load();
    const ch = supabase
      .channel(`swaps:${orderId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_substitutions', filter: `order_id=eq.${orderId}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [orderId]);
  return { rows, setRows };
}

function Line({ s }: { s: OrderSubstitution }) {
  const { t, textStart } = useI18n();
  const text =
    s.status === 'PENDING'
      ? `⏳ ${s.missing}${s.replacement ? ` → ${s.replacement}` : ''} · ${t('swap.waiting')}`
      : s.status === 'ACCEPTED' && s.replacement
        ? t('swap.accepted', { item: s.missing, swap: s.replacement })
        : t('swap.removed', { item: s.missing });
  return <Text className={`text-sm text-navy ${textStart}`}>{text}</Text>;
}

/** Customer side (track screen): answer "X is sold out — take Y?" */
export function SubstitutionsForClient({ order }: { order: Order }) {
  const { t, lang, textStart } = useI18n();
  const { rows, setRows } = useSubstitutions(order.id);
  const [busy, setBusy] = useState<number | null>(null);
  if (!rows.length) return null;

  const answer = async (s: OrderSubstitution, accept: boolean) => {
    setBusy(s.id);
    const { data, error } = await supabase.rpc('answer_substitution', { p_id: s.id, p_accept: accept }).single();
    setBusy(null);
    if (error) {
      const msg = t(`errors.${rpcErrorKey(error.message)}`);
      notify(msg);
      return;
    }
    setRows((r) => r.map((x) => (x.id === s.id ? (data as OrderSubstitution) : x)));
  };

  return (
    <Card className="gap-3">
      <Text className={`text-base font-black text-navy ${textStart}`}>🔄 {t('swap.title')}</Text>
      {rows.map((s) =>
        s.status === 'PENDING' ? (
          <View key={s.id} className="gap-2 rounded-2xl bg-brand-light p-3">
            <Text className={`font-bold text-navy ${textStart}`}>{t('swap.ask', { item: s.missing })}</Text>
            <Text className={`text-sm text-navy-soft ${textStart}`}>
              {s.replacement
                ? `${t('swap.offer', { swap: s.replacement })}${s.replacement_price_lbp ? ` · ${formatLbp(s.replacement_price_lbp, lang)}` : ''}`
                : t('swap.none')}
            </Text>
            <Row className="gap-2">
              {s.replacement ? (
                <Button title={t('swap.accept')} className="h-11 flex-1" loading={busy === s.id} onPress={() => answer(s, true)} />
              ) : null}
              <Button
                title={s.replacement ? t('swap.remove') : t('swap.removeOnly')}
                variant="outline"
                className="h-11 flex-1"
                disabled={busy === s.id}
                onPress={() => answer(s, false)}
              />
            </Row>
          </View>
        ) : (
          <Line key={s.id} s={s} />
        ),
      )}
    </Card>
  );
}

/** Captain side (job screen): report a sold-out item and suggest a replacement. */
export function SubstitutionsForDriver({ order }: { order: Order }) {
  const { t, lang, textStart } = useI18n();
  const { rows } = useSubstitutions(order.id);
  const navBar = useAndroidBottomInset();
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState('');
  const [missingPrice, setMissingPrice] = useState(0);
  const [replacement, setReplacement] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<'USD' | 'LBP'>('LBP');
  const [sending, setSending] = useState(false);

  const active = order.service_type === 'STORE_ORDER' && (order.status === 'ASSIGNED' || order.status === 'PICKED_UP');
  if (order.service_type !== 'STORE_ORDER') return null;
  const lines = order.cart_items ?? [];

  const reset = () => {
    setMissing('');
    setMissingPrice(0);
    setReplacement('');
    setPrice('');
  };

  const send = async () => {
    if (!missing.trim()) return;
    setSending(true);
    const { error } = await supabase
      .rpc('propose_substitution', {
        p_order_id: order.id,
        p_missing: missing.trim(),
        p_missing_price_lbp: missingPrice,
        p_replacement: replacement.trim() || null,
        p_replacement_amount: Number(price.replace(/[^\d.]/g, '')) || 0,
        p_currency: currency,
      })
      .single();
    setSending(false);
    if (error) {
      notify(t(`errors.${rpcErrorKey(error.message)}`));
      return;
    }
    setOpen(false);
    reset();
  };

  return (
    <Card className="gap-2">
      {order.if_unavailable ? (
        <Text className={`text-sm font-bold text-navy ${textStart}`}>
          {t('swap.pref', { pref: t(`cart.ifOptions.${order.if_unavailable}`) })}
        </Text>
      ) : null}
      {rows.map((s) => <Line key={s.id} s={s} />)}
      {active ? <Button title={t('swap.button')} variant="outline" onPress={() => setOpen(true)} /> : null}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View className="flex-1 justify-end bg-navy-deep/70">
          <View className="max-h-[85%] rounded-t-[32px] bg-white p-5" style={{ paddingBottom: 24 + navBar }}>
            <Row className="mb-3 items-center justify-between">
              <Text className="text-xl font-black text-navy">{t('swap.title')}</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={10}>
                <Text className="text-xl font-black text-navy">✕</Text>
              </Pressable>
            </Row>
            <ScrollView keyboardShouldPersistTaps="handled">
              {lines.length ? (
                <>
                  <Text className={`mb-2 text-sm font-semibold text-navy-soft ${textStart}`}>{t('swap.which')}</Text>
                  <Row className="mb-3 flex-wrap gap-2">
                    {lines.map((l) => (
                      <Chip
                        key={l.id}
                        label={`${l.qty}× ${l.name}`}
                        active={missing === l.name}
                        onPress={() => {
                          setMissing(l.name);
                          setMissingPrice(Number(l.price_lbp)); // one unit; report twice if two are missing
                        }}
                      />
                    ))}
                  </Row>
                </>
              ) : null}
              <Field
                label={lines.length ? t('swap.typeItem') : t('swap.which')}
                value={missing}
                onChangeText={(v) => {
                  setMissing(v);
                  setMissingPrice(lines.find((l) => l.name === v) ? missingPrice : 0);
                }}
                maxLength={200}
              />
              <Field label={t('swap.replacement')} value={replacement} onChangeText={setReplacement} maxLength={200} />
              {replacement.trim() ? (
                <>
                  <Text className={`mb-1.5 text-sm font-semibold text-navy-soft ${textStart}`}>{t('swap.replacementPrice')}</Text>
                  <Row className="mb-3 gap-2">
                    <View className="flex-1">
                      <Field value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0" className="mb-0" />
                    </View>
                    <Chip label="$ USD" active={currency === 'USD'} onPress={() => setCurrency('USD')} />
                    <Chip label="ل.ل LBP" active={currency === 'LBP'} onPress={() => setCurrency('LBP')} />
                  </Row>
                </>
              ) : null}
              {missingPrice ? <Text className={`mb-3 text-xs text-gray-500 ${textStart}`}>{formatLbp(missingPrice, lang)}</Text> : null}
              <Button title={t('swap.send')} onPress={send} loading={sending} disabled={!missing.trim()} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Card>
  );
}
