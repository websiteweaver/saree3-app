// notify-status — tells the client what's happening with their order:
// a push in the app, and a WhatsApp message if they booked on WhatsApp.
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, json, sendExpoPush } from '../_shared/expo-push.ts';
import { firstName, sendTemplateLogged, sendTextLogged, windowOpen } from '../_shared/whatsapp.ts';

type Copy = Record<string, { ar: [string, string]; en: [string, string] }>;

// Urgent moto rides carry the customer, so the wording is about them, not a parcel.
const RIDE_COPY: Copy = {
  ASSIGNED: {
    ar: ['لقينالك كابتن ✅', 'كابتن الموتو جايي ياخدك. فيك تتابعه مباشرة.'],
    en: ['Captain found ✅', 'Your motorcycle captain is coming to pick you up.'],
  },
  ARRIVED: {
    ar: ['الكابتن وصل 📍', 'كابتن الموتو ناطرك.'],
    en: ['Your captain is here 📍', 'Your motorcycle captain is waiting for you.'],
  },
  PICKED_UP: {
    ar: ['يلّا منطلق 🏍️', 'بالطريق ع المكان يلي بدك ياه.'],
    en: ['On your way 🏍️', 'Heading to your destination.'],
  },
  COMPLETED: {
    ar: ['وصلت بالسلامة 🎉', 'شكراً لاختيارك سريع.'],
    en: ['You have arrived 🎉', 'Thanks for riding with SAREE3.'],
  },
  CANCELLED: {
    ar: ['انلغى المشوار', 'تم إلغاء مشوارك.'],
    en: ['Ride cancelled', 'Your ride was cancelled.'],
  },
};

const COPY: Copy = {
  ASSIGNED: {
    ar: ['تم تعيين سائق ✅', 'السائق بالطريق لعندك. فيك تتابعه مباشرة.'],
    en: ['Driver assigned ✅', 'Your driver is on the way. Track them live.'],
  },
  ARRIVED: {
    ar: ['السائق وصل 📍', 'السائق عند نقطة الاستلام.'],
    en: ['Driver arrived 📍', 'Your driver is at the pickup point.'],
  },
  PICKED_UP: {
    ar: ['تم الاستلام 🏍️', 'الطلب بالطريق. ما إلك إلا سريع!'],
    en: ['Picked up 🏍️', 'On the way to drop-off.'],
  },
  COMPLETED: {
    ar: ['تم التوصيل 🎉', 'شكراً لاختيارك سريع.'],
    en: ['Delivered 🎉', 'Thanks for choosing SAREE3.'],
  },
  CANCELLED: {
    ar: ['تم إلغاء الطلب', 'تم إلغاء طلبك.'],
    en: ['Order cancelled', 'Your order was cancelled.'],
  },
};

Deno.serve(async (req) => {
  if (!isServiceCall(req)) return json({ error: 'unauthorized' }, 401);

  const { order_id, status, arrived } = await req.json();
  const key = arrived && status === 'ASSIGNED' ? 'ARRIVED' : status;
  if (!COPY[key]) return json({ skipped: key });

  const supabase = adminClient();
  const { data: order } = await supabase
    .from('orders').select('id, client_id, driver_id, service_type, booked_contact_id, tracking_token, store_name, package_notes, item_price_lbp').eq('id', order_id).single();
  if (!order) return json({ error: 'order not found' }, 404);
  const copy = (order.service_type === 'URGENT' ? RIDE_COPY : COPY)[key];
  const wa = order.booked_contact_id ? await whatsappBooker(supabase, order, key, copy) : null;
  const restaurant = key === 'ASSIGNED' && order.service_type === 'STORE_ORDER' ? await whatsappRestaurant(supabase, order) : null;

  const [{ data: tokens }, { data: profile }] = await Promise.all([
    supabase.from('push_tokens').select('token').eq('user_id', order.client_id),
    supabase.from('profiles').select('language').eq('id', order.client_id).single(),
  ]);

  const [title, body] = profile?.language === 'en' ? copy.en : copy.ar;
  await sendExpoPush(
    supabase,
    (tokens ?? []).map((t) => ({
      to: t.token,
      title,
      body,
      channelId: 'orders',
      sound: 'default',
      data: { type: 'ORDER_STATUS', orderId: order_id, status: key },
    })),
  );
  return json({ ok: true, wa, restaurant });
});

/** Orders booked on WhatsApp: the same update as the push, sent in the chat (inside the 24-hour window). */
async function whatsappBooker(supabase: any, order: any, key: string, copy: { ar: [string, string]; en: [string, string] }) {
  const [{ data: contact }, { data: priv }, { data: settings }, { data: driver }] = await Promise.all([
    supabase.from('contacts').select('id, phone, language, opted_out_at, last_inbound_at').eq('id', order.booked_contact_id).single(),
    supabase.from('order_private').select('recipient_contact_id').eq('order_id', order.id).maybeSingle(),
    supabase.from('app_settings').select('tracking_base_url').eq('id', 1).single(),
    order.driver_id ? supabase.from('profiles').select('full_name').eq('id', order.driver_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!contact || contact.opted_out_at) return 'skipped';
  // They are also the recipient: wa-notify already keeps them posted.
  if (priv?.recipient_contact_id === contact.id && key !== 'ARRIVED') return 'recipient_gets_it';
  if (!windowOpen(contact.last_inbound_at)) return 'window_closed';

  const ar = contact.language !== 'en';
  const [title, body] = ar ? copy.ar : copy.en;
  const ref = String(order.id).slice(0, 6).toUpperCase();
  const captain = firstName(driver?.full_name);
  const lines = [`*${title}*`, body];
  if (captain && (key === 'ASSIGNED' || key === 'ARRIVED')) lines.push(ar ? `الكابتن: ${captain}` : `Captain: ${captain}`);
  if (['ASSIGNED', 'ARRIVED', 'PICKED_UP'].includes(key)) lines.push(`${ar ? 'تتبّع' : 'Track'}: ${settings?.tracking_base_url}?t=${order.tracking_token}`);
  lines.push(`${ar ? 'رقم الطلب' : 'Order'} ${ref}`);
  const r = await sendTextLogged(supabase, contact, lines.join('\n'), { order_id: order.id, author: 'system' });
  return r.id ? 'sent' : r.error;
}

/**
 * Orders placed from a restaurant's menu in the app: when a captain accepts, the
 * restaurant gets a WhatsApp (template, from 76) with the items so it can start cooking.
 * The restaurant is found by the order's store name; its number is in restaurant_private.
 */
async function whatsappRestaurant(supabase: any, order: any) {
  const store = String(order.store_name ?? '').trim();
  if (!store) return 'no_store';
  const { data: places } = await supabase.from('restaurants').select('id, name, name_ar');
  const place = (places ?? []).find(
    (r: any) => r.name?.trim().toLowerCase() === store.toLowerCase() || r.name_ar?.trim() === store,
  );
  if (!place) return 'not_a_listed_restaurant';
  const { data: priv } = await supabase.from('restaurant_private').select('notify_whatsapp').eq('restaurant_id', place.id).maybeSingle();
  const phone = String(priv?.notify_whatsapp ?? '').replace(/\D/g, '');
  if (!phone) return 'no_restaurant_number';

  const { data: contact, error } = await supabase
    .from('contacts')
    .upsert({ phone, source: 'whatsapp', name: place.name_ar ?? place.name }, { onConflict: 'phone', ignoreDuplicates: false })
    .select('id, phone')
    .single();
  if (error || !contact) return `contact: ${error?.message}`;

  const { data: driver } = order.driver_id
    ? await supabase.from('profiles').select('full_name').eq('id', order.driver_id).maybeSingle()
    : { data: null };
  // Template values can't hold line breaks: one line, items separated by " · ".
  const items = String(order.package_notes ?? '').split(/\n+/).map((l) => l.trim()).filter(Boolean).join(' · ').slice(0, 900) || '-';
  const total = `${Math.round(Number(order.item_price_lbp ?? 0)).toLocaleString('en-US')} ل.ل`;
  const ref = String(order.id).slice(0, 6).toUpperCase();
  const r = await sendTemplateLogged(supabase, contact, 'saree3_restaurant_order', 'ar', [ref, items, total, firstName(driver?.full_name) || 'سريع'], {
    order_id: order.id,
  });
  if (r.error) console.error(`notify-status: restaurant WhatsApp to ${phone} failed: ${r.error}`);
  return r.error ? `failed: ${r.error}` : 'sent';
}
