// wa-reprocess — an admin re-reads a restaurant menu photo that already arrived on 76.
// Used from the admin WhatsApp inbox ("Re-read menu") when reading failed the first time.
// WhatsApp keeps received media for about 30 days; wa_messages.meta.media_id points to it.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { publicKey } from '../_shared/keys.ts';
import { adminClient } from '../_shared/expo-push.ts';
import { copyToTeam, sendTextLogged, windowOpen } from '../_shared/whatsapp.ts';
import { applyDailyMenu, dailyRestaurantFor } from '../_shared/daily-menu.ts';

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
  const { data: isAdmin } = await userClient.rpc('is_admin');
  if (!isAdmin) return reply({ error: 'admin only' }, 403);

  const { message_id, restaurant_id } = await req.json();
  const supabase = adminClient();
  const { data: msg } = await supabase.from('wa_messages').select('id, contact_id, direction, meta').eq('id', message_id).single();
  const mediaId = (msg?.meta as any)?.media_id;
  if (!msg || msg.direction !== 'in' || !mediaId) return reply({ error: 'This message has no saved photo to read.' }, 400);
  const { data: contact } = await supabase.from('contacts').select('id, phone, last_inbound_at').eq('id', msg.contact_id).single();
  if (!contact) return reply({ error: 'contact not found' }, 404);

  // The kitchen this number belongs to, or the one the admin picked.
  let place = await dailyRestaurantFor(supabase, contact.phone);
  if (!place && restaurant_id) {
    const { data } = await supabase.from('restaurants').select('id, name, name_ar').eq('id', restaurant_id).maybeSingle();
    place = data as typeof place;
  }
  if (!place) return reply({ error: 'This number is not linked to a daily-menu restaurant.' }, 400);

  const r = await applyDailyMenu(supabase, place.id, { mediaId });
  if (!r.ok) {
    await copyToTeam(supabase, `⚠️ منيو ${place.name_ar} ما انقرا (إعادة)`, String(r.error ?? ''));
    return reply({ error: r.error ?? 'could not read the menu' }, 422);
  }
  const fmt = (n: number) => `${Math.round(n).toLocaleString('en-US')} ل.ل`;
  const lines = r.today.map((d) => `• ${d.name} · ${fmt(d.lbp)}${d.isNew ? ' 🆕' : ''}`).join('\n');
  const text = `✅ تم تحديث منيو ${r.day === 'tomorrow' ? 'بكرا (بيظهر بالتطبيق من نص الليل)' : 'اليوم'} لـ ${place.name_ar} على تطبيق سريع:\n${lines}` +
    (r.photos ? `\n📸 وانحطّت صور ${r.photos} من الأطباق من المنيو` : '') + `\nإذا في شي غلط، ابعتولنا المنيو من جديد.`;
  // Tell the kitchen too, when WhatsApp still allows a free message.
  const told = windowOpen(contact.last_inbound_at) ? !(await sendTextLogged(supabase, contact, text)).error : false;
  await copyToTeam(supabase, `🍲 منيو ${place.name_ar} انحطّ بالتطبيق ✅ (إعادة)`, r.today.map((d) => `${d.name} ${fmt(d.lbp)}`).join(' · '));
  return reply({ ok: true, day: r.day, dishes: r.today.length, photos: r.photos ?? 0, kitchen_told: told });
});
