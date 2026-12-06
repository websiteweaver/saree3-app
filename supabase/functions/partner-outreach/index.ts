// partner-outreach — invites shops and restaurants (Admin → Partners) to join SAREE3 on WhatsApp,
// from the AI number, with the approved marketing template saree3_partner_invite.
//   • only Lebanese mobile numbers (wa_phone), never anyone who said STOP before
//   • at most app_settings.partner_invites_per_day in 24 hours, so the number keeps a good rating
//   • replies are handled by wa-webhook: the team is notified and answers from the WhatsApp inbox
// Called from the admin panel with the admin's own JWT: { lead_ids?: number[] }.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { publicKey } from '../_shared/keys.ts';
import { adminClient } from '../_shared/expo-push.ts';
import { sendTemplateLogged } from '../_shared/whatsapp.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(), {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: isAdmin } = await userClient.rpc('is_admin');
  if (!isAdmin) return json({ error: 'admin only' }, 403);

  const body = await req.json().catch(() => ({}));
  const ids: number[] = Array.isArray(body?.lead_ids) ? body.lead_ids.map(Number).filter(Number.isFinite) : [];

  const supabase = adminClient();
  const { data: settings } = await supabase.from('app_settings').select('partner_invites_per_day').eq('id', 1).single();
  const perDay = settings?.partner_invites_per_day ?? 20;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count: sentToday } = await supabase.from('partner_leads').select('id', { count: 'exact', head: true }).gte('wa_sent_at', since);
  const room = Math.max(0, perDay - (sentToday ?? 0));
  if (room === 0) return json({ sent: 0, failed: 0, skipped: 0, left_today: 0 });

  let q = supabase.from('partner_leads').select('id, name, wa_phone').eq('status', 'new').not('wa_phone', 'is', null)
    .order('reviews', { ascending: false }).limit(room);
  if (ids.length) q = q.in('id', ids);
  const { data: leads, error } = await q;
  if (error) return json({ error: error.message }, 500);

  let sent = 0, failed = 0, skipped = 0;
  for (const lead of leads ?? []) {
    const now = new Date().toISOString();
    const { data: existing } = await supabase.from('contacts').select('id, phone, opted_out_at').eq('phone', lead.wa_phone).maybeSingle();
    if (existing?.opted_out_at) {
      await supabase.from('partner_leads').update({ status: 'opted_out', contact_id: existing.id, updated_at: now }).eq('id', lead.id);
      skipped++;
      continue;
    }
    // A number already used by another lead (one owner, two listings): one invite is enough.
    const { count: dup } = await supabase.from('partner_leads').select('id', { count: 'exact', head: true })
      .eq('wa_phone', lead.wa_phone).not('wa_sent_at', 'is', null);
    if (dup) {
      await supabase.from('partner_leads').update({ status: 'skip', notes: 'same number as another lead', updated_at: now }).eq('id', lead.id);
      skipped++;
      continue;
    }
    let contact = existing;
    if (!contact) {
      const { data: c, error: e } = await supabase.from('contacts')
        .insert({ phone: lead.wa_phone, name: lead.name, source: 'merchant', language: 'ar' })
        .select('id, phone, opted_out_at').single();
      if (e || !c) {
        await supabase.from('partner_leads').update({ status: 'failed', error: e?.message ?? 'contact', updated_at: now }).eq('id', lead.id);
        failed++;
        continue;
      }
      contact = c;
    }
    const r = await sendTemplateLogged(supabase, { id: contact.id, phone: contact.phone }, 'saree3_partner_invite', 'ar', [lead.name], { author: 'admin' });
    await supabase.from('partner_leads').update({
      status: r.id ? 'sent' : 'failed',
      contact_id: contact.id,
      wa_sent_at: r.id ? now : null,
      error: r.error ?? null,
      updated_at: now,
    }).eq('id', lead.id);
    if (r.id) sent++; else failed++;
  }
  return json({ sent, failed, skipped, left_today: Math.max(0, room - sent) });
});
