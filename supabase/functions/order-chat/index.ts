// order-chat — relays order messages without anyone seeing a phone number.
//   captain → recipient: WhatsApp (text inside the 24 h window, template outside) + push to the sender
//   recipient (from wa-webhook) → captain: push
//   sender / shop / admin → captain: push
// Called by the order_messages insert trigger with the service-role key.
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, json, sendExpoPush } from '../_shared/expo-push.ts';
import { appFirst, firstName, sendTemplateLogged, sendTextLogged, windowOpen, type Lang } from '../_shared/whatsapp.ts';

Deno.serve(async (req) => {
  if (!isServiceCall(req)) {
    return json({ error: 'unauthorized' }, 401);
  }
  const { message_id } = await req.json();
  const supabase = adminClient();

  const { data: msg } = await supabase.from('order_messages').select('*').eq('id', message_id).single();
  if (!msg) return json({ error: 'message not found' }, 404);
  const { data: order } = await supabase
    .from('orders')
    .select('id, client_id, driver_id, merchant_id, status, recipient_name, service_type')
    .eq('id', msg.order_id)
    .single();
  if (!order) return json({ error: 'order not found' }, 404);

  const pushTo = async (userIds: Array<string | null>, title: { ar: string; en: string }, body: string) => {
    const ids = [...new Set(userIds.filter(Boolean) as string[])];
    if (!ids.length) return;
    const [{ data: tokens }, { data: profiles }] = await Promise.all([
      supabase.from('push_tokens').select('token, user_id').in('user_id', ids),
      supabase.from('profiles').select('id, language').in('id', ids),
    ]);
    const lang = new Map((profiles ?? []).map((p) => [p.id, p.language]));
    await sendExpoPush(
      supabase,
      (tokens ?? []).map((t) => ({
        to: t.token,
        title: lang.get(t.user_id) === 'en' ? title.en : title.ar,
        body: body.slice(0, 180),
        channelId: 'orders',
        sound: 'default',
        priority: 'high',
        data: { type: 'ORDER_MESSAGE', orderId: order.id },
      })),
    );
  };

  if (msg.sender === 'driver') {
    const { data: priv } = await supabase.from('order_private').select('recipient_contact_id').eq('order_id', order.id).maybeSingle();
    const { data: contact } = priv?.recipient_contact_id
      ? await supabase.from('contacts').select('*').eq('id', priv.recipient_contact_id).single()
      : { data: null };

    let waStatus: string | null = order.service_type === 'URGENT' ? null : 'no_recipient';
    if (contact && !contact.opted_out_at) {
      const lang: Lang = contact.language === 'en' ? 'en' : 'ar';
      const [{ data: merchant }, { data: client }, { data: driver }] = await Promise.all([
        order.merchant_id ? supabase.from('merchants').select('business_name').eq('id', order.merchant_id).maybeSingle() : Promise.resolve({ data: null }),
        order.client_id ? supabase.from('profiles').select('full_name').eq('id', order.client_id).maybeSingle() : Promise.resolve({ data: null }),
        supabase.from('profiles').select('full_name').eq('id', order.driver_id).maybeSingle(),
      ]);
      const sender = merchant?.business_name || firstName(client?.full_name) || 'SAREE3';
      const captain = firstName(driver?.full_name) || (lang === 'ar' ? 'الكابتن' : 'Captain');
      const c = { id: contact.id, phone: contact.phone };
      // Free text inside the 24-hour window; outside it, the app notification if they have the app,
      // and only otherwise the (charged) template.
      const r = windowOpen(contact.last_inbound_at)
        ? await sendTextLogged(supabase, c, `🏍️ ${lang === 'ar' ? 'الكابتن' : 'Captain'} ${captain}: ${msg.body}`, { order_id: order.id, author: 'driver' })
        : await appFirst(supabase, contact.phone, { title: `🏍️ ${lang === 'ar' ? 'الكابتن' : 'Captain'} ${captain}`, body: msg.body, data: { type: 'ORDER_MESSAGE', orderId: order.id } },
            () => sendTemplateLogged(supabase, c, 'saree3_captain_message', lang, [sender, msg.body], { order_id: order.id, author: 'driver' }));
      waStatus = r.id ? 'sent' : 'failed';
    } else if (contact?.opted_out_at) {
      waStatus = 'opted_out';
    }
    // Booked on WhatsApp (e.g. a moto ride, or the sender at pickup): the booker gets it in the chat too.
    const { data: booked } = await supabase.from('orders').select('booked_contact_id').eq('id', order.id).single();
    if (booked?.booked_contact_id && booked.booked_contact_id !== contact?.id) {
      const { data: booker } = await supabase.from('contacts').select('*').eq('id', booked.booked_contact_id).single();
      if (booker && !booker.opted_out_at) {
        const lang: Lang = booker.language === 'en' ? 'en' : 'ar';
        const { data: driver } = await supabase.from('profiles').select('full_name').eq('id', order.driver_id).maybeSingle();
        const captain = firstName(driver?.full_name) || (lang === 'ar' ? 'الكابتن' : 'Captain');
        const b = { id: booker.id, phone: booker.phone };
        const r = windowOpen(booker.last_inbound_at)
          ? await sendTextLogged(supabase, b, `🏍️ ${lang === 'ar' ? 'الكابتن' : 'Captain'} ${captain}: ${msg.body}`, { order_id: order.id, author: 'driver' })
          : await appFirst(supabase, booker.phone, { title: `🏍️ ${lang === 'ar' ? 'الكابتن' : 'Captain'} ${captain}`, body: msg.body, data: { type: 'ORDER_MESSAGE', orderId: order.id } },
              () => sendTemplateLogged(supabase, b, 'saree3_captain_message', lang, ['SAREE3', msg.body], { order_id: order.id, author: 'driver' }));
        if (!contact) waStatus = r.id ? 'sent' : 'failed';
      }
    }
    await supabase.from('order_messages').update({ wa_status: waStatus }).eq('id', msg.id);
    await pushTo([order.client_id, order.merchant_id], { ar: '💬 رسالة من الكابتن', en: '💬 Message from your captain' }, msg.body);
    return json({ ok: true, wa: waStatus });
  }

  if (msg.sender === 'recipient') {
    const who = firstName(order.recipient_name);
    await pushTo([order.driver_id], { ar: `💬 ${who || 'المستلم'}`, en: `💬 ${who || 'Recipient'}` }, msg.body);
    await pushTo([order.client_id, order.merchant_id], { ar: '💬 ردّ المستلم', en: '💬 Recipient replied' }, msg.body);
    return json({ ok: true });
  }

  // client, shop or admin → captain
  await pushTo([order.driver_id], { ar: '💬 رسالة بخصوص الطلب', en: '💬 Message about the order' }, msg.body);
  return json({ ok: true });
});
