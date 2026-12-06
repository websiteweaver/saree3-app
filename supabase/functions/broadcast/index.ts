// broadcast — admin sends an offer / announcement:
//   • push notification to app users (clients, drivers, or everyone)
//   • WhatsApp template to contacts who said YES to offers (never to anyone else),
//     capped by the daily limit Meta gives the account.
// Called from the admin panel with the admin's own JWT, or by the database (send_announcements).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { isServiceCall, publicKey } from '../_shared/keys.ts';
import { adminClient, json, sendExpoPush } from '../_shared/expo-push.ts';
import { firstName, sendTemplateLogged, type Lang } from '../_shared/whatsapp.ts';
import type { TemplateName } from '../_shared/wa-templates.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(), {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  // An admin from the panel, or the database's own announcements (new stores, offers).
  if (!isServiceCall(req)) {
    const { data: isAdmin } = await userClient.rpc('is_admin');
    if (!isAdmin) return json({ error: 'admin only' }, 403);
  }

  const { broadcast_id } = await req.json();
  const supabase = adminClient();
  const { data: b } = await supabase.from('broadcasts').select('*').eq('id', broadcast_id).single();
  if (!b) return reply({ error: 'broadcast not found' }, 404);

  // ---- push to app users ----
  let pushed = 0;
  if (b.send_push) {
    let q = supabase.from('profiles').select('id, language');
    if (b.audience === 'CLIENTS') q = q.eq('role', 'client');
    if (b.audience === 'DRIVERS') q = q.eq('role', 'driver');
    const { data: users } = await q;
    const lang = new Map((users ?? []).map((u) => [u.id, u.language]));
    const ids = [...lang.keys()];
    const tokens: Array<{ token: string; user_id: string }> = [];
    for (let i = 0; i < ids.length; i += 500) {
      const { data } = await supabase.from('push_tokens').select('token, user_id').in('user_id', ids.slice(i, i + 500));
      tokens.push(...(data ?? []));
    }
    await sendExpoPush(
      supabase,
      tokens.map((t) => {
        const en = lang.get(t.user_id) === 'en' && b.title_en && b.body_en;
        return {
          to: t.token,
          title: en ? b.title_en : b.title_ar,
          body: en ? b.body_en : b.body_ar,
          channelId: 'promos',
          sound: 'default',
          data: { type: 'PROMO', broadcastId: b.id, ...(b.restaurant_id ? { restaurantId: b.restaurant_id } : {}) },
        };
      }),
    );
    pushed = tokens.length;
  }

  // ---- WhatsApp to opted-in contacts (drivers never get marketing) ----
  let waSent = 0;
  let waSkipped = 0;
  if (b.send_whatsapp && b.audience !== 'DRIVERS') {
    const { data: settings } = await supabase.from('app_settings').select('wa_daily_marketing_limit, app_download_url').eq('id', 1).single();
    const { data: recent } = await supabase
      .from('wa_messages')
      .select('contact_id')
      .eq('category', 'marketing')
      .eq('direction', 'out')
      .gte('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString());
    const reachedToday = new Set((recent ?? []).map((r) => r.contact_id));
    const room = Math.max(0, (settings?.wa_daily_marketing_limit ?? 250) - reachedToday.size);

    const { data: audience } = await supabase
      .from('contacts')
      .select('id, phone, name, language')
      .eq('marketing_opt_in', true)
      .is('opted_out_at', null)
      .neq('source', 'driver')
      .order('marketing_opt_in_at', { ascending: true });
    const fresh = (audience ?? []).filter((c) => !reachedToday.has(c.id));
    const batch = fresh.slice(0, room);
    waSkipped = (audience ?? []).length - batch.length;

    for (let i = 0; i < batch.length; i += 20) {
      const results = await Promise.all(
        batch.slice(i, i + 20).map((c) => {
          const lang: Lang = c.language === 'en' && b.title_en && b.body_en ? 'en' : 'ar';
          const offer = lang === 'en' ? `${b.title_en} — ${b.body_en}` : `${b.title_ar} — ${b.body_ar}`;
          const name = firstName(c.name) || (lang === 'ar' ? 'صديقنا' : 'there');
          return sendTemplateLogged(
            supabase,
            { id: c.id, phone: c.phone },
            (b.wa_template || 'saree3_offer') as TemplateName,
            lang,
            [name, offer, settings?.app_download_url ?? 'https://saree3-app.com'],
            { broadcast_id: b.id },
          );
        }),
      );
      waSent += results.filter((r) => r.id).length;
    }
  }

  await supabase
    .from('broadcasts')
    .update({ sent_count: pushed, wa_sent_count: b.send_whatsapp ? waSent : null, wa_skipped_count: b.send_whatsapp ? waSkipped : null })
    .eq('id', b.id);
  return reply({ pushed, whatsapp_sent: waSent, whatsapp_waiting: waSkipped });
});
