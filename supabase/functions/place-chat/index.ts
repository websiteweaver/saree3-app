// place-chat — a new message between a customer and a place (pharmacy…): app notification to the
// other side. Customer → every staff phone of that place; place → the customer.
// Called by send_place_message() with the service-role key.
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, json, sendExpoPush } from '../_shared/expo-push.ts';

Deno.serve(async (req) => {
  if (!isServiceCall(req)) return json({ error: 'unauthorized' }, 401);
  const { message_id } = await req.json().catch(() => ({}));
  const supabase = adminClient();

  const { data: msg } = await supabase.from('place_messages').select('id, chat_id, from_place, body').eq('id', message_id).single();
  if (!msg) return json({ error: 'message not found' }, 404);
  const { data: chat } = await supabase.from('place_chats').select('id, restaurant_id, client_id').eq('id', msg.chat_id).single();
  if (!chat) return json({ error: 'chat not found' }, 404);
  const { data: place } = await supabase.from('restaurants').select('name, name_ar').eq('id', chat.restaurant_id).single();

  let to: string[] = [];
  let title = { ar: '', en: '' };
  if (msg.from_place) {
    to = [chat.client_id];
    title = { ar: `💬 ${place?.name_ar ?? place?.name ?? 'سريع'}`, en: `💬 ${place?.name ?? 'SAREE3'}` };
  } else {
    const { data: staff } = await supabase.from('restaurant_staff').select('profile_id').eq('restaurant_id', chat.restaurant_id);
    to = (staff ?? []).map((s) => s.profile_id);
    const { data: client } = await supabase.from('profiles').select('full_name').eq('id', chat.client_id).single();
    const who = (client?.full_name ?? '').split(' ')[0] || 'زبون';
    title = { ar: `💬 رسالة من ${who}`, en: `💬 Message from ${who}` };
  }
  if (!to.length) return json({ skipped: 'nobody to notify' });

  const [{ data: tokens }, { data: profiles }] = await Promise.all([
    supabase.from('push_tokens').select('token, user_id').in('user_id', to),
    supabase.from('profiles').select('id, language').in('id', to),
  ]);
  const lang = new Map((profiles ?? []).map((p) => [p.id, p.language]));
  await sendExpoPush(
    supabase,
    (tokens ?? []).map((t) => ({
      to: t.token,
      title: lang.get(t.user_id) === 'en' ? title.en : title.ar,
      body: String(msg.body).slice(0, 180),
      channelId: 'orders',
      sound: 'default',
      priority: 'high',
      data: { type: 'PLACE_CHAT', chatId: chat.id, placeId: chat.restaurant_id, toPlace: !msg.from_place },
    })),
  );
  return json({ ok: true, notified: to.length });
});
