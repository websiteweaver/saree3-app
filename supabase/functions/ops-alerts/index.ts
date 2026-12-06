// ops-alerts — tells the SAREE3 team (admins' phones + the team WhatsApp copy) when something needs
// a person. Called by the database with the service-role key:
//   { order_ids }    orders still searching for a captain after 8 minutes (every 2 min)
//   { menu_missing } home kitchens that haven't sent today's menu (10:30)
//   { health }       the daily report of what failed in the last 24 hours (21:00)
//   • app notification to every admin
//   • a WhatsApp copy to the team number (free while that chat is open, as for new orders)
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, json, sendExpoPush } from '../_shared/expo-push.ts';
import { copyToTeam } from '../_shared/whatsapp.ts';

Deno.serve(async (req) => {
  if (!isServiceCall(req)) return json({ error: 'unauthorized' }, 401);
  const payload = await req.json().catch(() => ({}));
  const supabase = adminClient();

  // To every admin's phone (+ the team's WhatsApp copy).
  const tellTeam = async (title: string, body: string, data: Record<string, unknown>) => {
    const { data: admins } = await supabase.from('profiles').select('id').eq('role', 'admin');
    const { data: tokens } = await supabase.from('push_tokens').select('token').in('user_id', (admins ?? []).map((a) => a.id));
    await sendExpoPush(supabase, (tokens ?? []).map((t) => ({ to: t.token, title, body: body.slice(0, 300), channelId: 'orders', sound: 'default', data })));
    await copyToTeam(supabase, title, body.slice(0, 900));
  };

  // Home kitchens that haven't sent today's menu (10:30).
  if (Array.isArray(payload.menu_missing) && payload.menu_missing.length) {
    await tellTeam('🍲 منيو اليوم ما وصل', `ما بعتوا منيو اليوم لهلّق: ${payload.menu_missing.join('، ')}.\nاتصلوا فيهن قبل الغدا.`, { type: 'MENU_MISSING' });
    return json({ ok: true, menu_missing: payload.menu_missing.length });
  }

  // Daily health report (21:00).
  if (payload.health) {
    const h = payload.health as Record<string, number>;
    const problems = (h.wa_failed ?? 0) + (h.voice_failed ?? 0) + (h.media_failed ?? 0) + (h.stuck ?? 0);
    const body = [
      `✅ طلبات خلصت: ${h.completed ?? 0} · ❌ ملغية: ${h.cancelled ?? 0}`,
      `⏰ طلبات علقت بلا كابتن: ${h.stuck ?? 0}`,
      `💬 رسايل واتساب ما راحت: ${h.wa_failed ?? 0}`,
      `🎤 فويسات ما انقرت: ${h.voice_failed ?? 0} · 🖼️ صور ما انقرت: ${h.media_failed ?? 0}`,
      `💵 رسايل واتساب مدفوعة: ${h.paid_whatsapp ?? 0}`,
    ].join('\n');
    await tellTeam(problems ? '⚠️ تقرير سريع اليومي: في مشاكل' : '📊 تقرير سريع اليومي: كلو تمام', body, { type: 'HEALTH' });
    return json({ ok: true, problems });
  }

  const ids: string[] = Array.isArray(payload.order_ids) ? payload.order_ids : [];
  if (!ids.length) return json({ skipped: 'nothing stuck' });
  const { data: orders } = await supabase
    .from('orders')
    .select('id, service_type, store_name, pickup_address, dropoff_address, created_at, dispatch_round')
    .in('id', ids);
  if (!orders?.length) return json({ skipped: 'not found' });

  const kind: Record<string, string> = { PICKUP_DROPOFF: '📦 توصيلة', STORE_ORDER: '🛍️ طلب من محل', URGENT: '🏍️ موتو' };
  const lines = orders.map((o) => {
    const mins = Math.round((Date.now() - new Date(o.created_at).getTime()) / 60000);
    return `#${String(o.id).slice(0, 8)} · ${kind[o.service_type] ?? o.service_type}${o.store_name ? ` · ${o.store_name}` : ''} · ${mins} د\n↑ ${o.pickup_address ?? '-'}\n↓ ${o.dropoff_address ?? '-'}`;
  });
  const title = orders.length === 1 ? '⏰ طلب بلا كابتن' : `⏰ ${orders.length} طلبات بلا كابتن`;
  const body = `ما حدا قبل بعد. عيّن كابتن من Admin → Orders.\n\n${lines.join('\n\n')}`;

  await tellTeam(title, body, { type: 'STUCK_ORDERS', orderIds: ids });

  return json({ ok: true, alerted: orders.length });
});
