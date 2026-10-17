// wa-notify — WhatsApps the person receiving an order as it moves:
// captain assigned → picked up (amount due) → delivered (asks once about offers) → cancelled.
// Called by the orders status trigger with the service-role key. Drivers never see the number.
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, json } from '../_shared/expo-push.ts';
import { firstName, lbp, sendTemplateLogged, type Lang } from '../_shared/whatsapp.ts';

Deno.serve(async (req) => {
  if (!isServiceCall(req)) {
    return json({ error: 'unauthorized' }, 401);
  }
  const { order_id, status } = await req.json();
  const supabase = adminClient();

  const [{ data: settings }, { data: order }, { data: priv }] = await Promise.all([
    supabase.from('app_settings').select('wa_notify_recipients, tracking_base_url').eq('id', 1).single(),
    supabase.from('orders').select('*').eq('id', order_id).single(),
    supabase.from('order_private').select('recipient_phone, recipient_contact_id').eq('order_id', order_id).maybeSingle(),
  ]);
  if (!settings?.wa_notify_recipients) return json({ skipped: 'disabled' });
  if (!order || !priv?.recipient_contact_id) return json({ skipped: 'no recipient' });

  const { data: contact } = await supabase.from('contacts').select('*').eq('id', priv.recipient_contact_id).single();
  if (!contact) return json({ skipped: 'no contact' });
  if (contact.opted_out_at) return json({ skipped: 'opted out' });

  const [{ data: merchant }, { data: client }, { data: driver }] = await Promise.all([
    order.merchant_id ? supabase.from('merchants').select('business_name').eq('id', order.merchant_id).maybeSingle() : Promise.resolve({ data: null }),
    order.client_id ? supabase.from('profiles').select('full_name, phone_number').eq('id', order.client_id).maybeSingle() : Promise.resolve({ data: null }),
    order.driver_id ? supabase.from('profiles').select('full_name').eq('id', order.driver_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const lang: Lang = contact.language === 'en' ? 'en' : 'ar';
  const name = firstName(order.recipient_name) || firstName(contact.name) || (lang === 'ar' ? 'صديقنا' : 'there');
  const sender = merchant?.business_name || firstName(client?.full_name) || 'SAREE3';
  const captain = firstName(driver?.full_name) || (lang === 'ar' ? 'سريع' : 'SAREE3');
  const track = `${settings.tracking_base_url}?t=${order.tracking_token}`;
  const due =
    order.payment_method === 'CASH' && order.total_lbp > 0
      ? lbp(order.total_lbp, lang)
      : lang === 'ar' ? 'لا شي، مدفوع ✅' : 'nothing, already paid ✅';

  const c = { id: contact.id, phone: contact.phone };
  const ctx = { order_id };
  let r;
  switch (status) {
    case 'ASSIGNED':
      if (order.recipient_notified_at) return json({ skipped: 'already notified' });
      r = await sendTemplateLogged(supabase, c, 'saree3_order_assigned', lang, [name, sender, captain, track], ctx);
      if (r.id) await supabase.from('orders').update({ recipient_notified_at: new Date().toISOString() }).eq('id', order_id);
      break;
    case 'PICKED_UP':
      r = await sendTemplateLogged(supabase, c, 'saree3_order_on_the_way', lang, [name, captain, sender, due, track], ctx);
      if (r.id && !order.recipient_notified_at) {
        await supabase.from('orders').update({ recipient_notified_at: new Date().toISOString() }).eq('id', order_id);
      }
      break;
    case 'COMPLETED': {
      // Ask about offers at most once every 60 days, and never if they already said yes.
      const askedRecently = contact.offer_asked_at && Date.now() - new Date(contact.offer_asked_at).getTime() < 60 * 864e5;
      const ask = !contact.marketing_opt_in && !askedRecently;
      r = await sendTemplateLogged(supabase, c, ask ? 'saree3_order_delivered' : 'saree3_order_delivered_thanks', lang, [sender], ctx);
      if (r.id && ask) await supabase.from('contacts').update({ offer_asked_at: new Date().toISOString() }).eq('id', contact.id);
      break;
    }
    case 'CANCELLED':
      if (!order.recipient_notified_at) return json({ skipped: 'recipient never notified' });
      r = await sendTemplateLogged(supabase, c, 'saree3_order_cancelled', lang, [name, sender], ctx);
      break;
    default:
      return json({ skipped: status });
  }
  return json({ ok: !r?.error, error: r?.error });
});
