// notify-status — tells the client what's happening with their order:
// a push in the app, and a WhatsApp message if they booked on WhatsApp.
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, json, sendExpoPush } from '../_shared/expo-push.ts';
import { copyToTeam, firstName, lbp, sendTemplateLogged, sendTextLogged, windowOpen } from '../_shared/whatsapp.ts';

type Copy = Record<string, { ar: [string, string]; en: [string, string] }>;

// Urgent moto rides carry the customer, so the wording is about them, not a parcel.
const RIDE_COPY: Copy = {
  PLACED: {
    ar: ['وصلنا طلبك 👌', 'عم ندوّر على أقرب كابتن موتو.'],
    en: ['Request received 👌', 'Finding the nearest motorcycle captain.'],
  },
  ASSIGNED: {
    ar: ['لقينالك كابتن ✅', 'كابتن الموتو جايي ياخدك. فيك تتابعه مباشرة.'],
    en: ['Captain found ✅', 'Your motorcycle captain is coming to pick you up.'],
  },
  ARRIVED: {
    ar: ['الكابتن وصل 📍', 'كابتن الموتو ناطرك.'],
    en: ['Your captain is here 📍', 'Your motorcycle captain is waiting for you.'],
  },
  NEAR: {
    ar: ['الكابتن قرّب 🏍️', 'كابتن الموتو صار قريب منك، جهّز حالك.'],
    en: ['Your captain is almost there 🏍️', 'Your motorcycle captain is a minute or two away. Get ready.'],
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

// Orders from a restaurant / shop: the customer hears each step of the food's journey.
const STORE_COPY: Copy = {
  PLACED: {
    ar: ['وصلنا طلبك 👌', 'عم نحضّر طلبك وندوّر على أقرب كابتن.'],
    en: ['We got your order 👌', 'We are processing it and finding the nearest captain.'],
  },
  ASSIGNED: {
    ar: ['المطعم استلم طلبك 👨‍🍳', 'الكابتن قبل الطلب وبلّغنا المحل، عم يحضّروه هلق.'],
    en: ['The restaurant has your order 👨‍🍳', 'A captain accepted it and the place is preparing it now.'],
  },
  ARRIVED: {
    ar: ['الكابتن ناطر طلبك 🕐', 'الكابتن وصل عالمحل وناطر طلبك يجهز.'],
    en: ['Your captain is waiting for your order 🕐', 'The captain is at the restaurant, waiting for your order.'],
  },
  PICKED_UP: {
    ar: ['طلبك بالطريق 🛵', 'الكابتن استلم طلبك وجايي لعندك.'],
    en: ['Your order is on the way 🛵', 'The captain picked it up and is heading to you.'],
  },
  NEAR: {
    ar: ['الكابتن قرّب 📍', 'طلبك صار قريب، دقيقة أو دقيقتين وبيوصل.'],
    en: ['Almost there 📍', 'Your order is a minute or two away.'],
  },
  COMPLETED: {
    ar: ['صحتين 🎉', 'وصل طلبك. شكراً لاختيارك سريع.'],
    en: ['Enjoy 🎉', 'Your order was delivered. Thanks for choosing SAREE3.'],
  },
  CANCELLED: {
    ar: ['تم إلغاء الطلب', 'تم إلغاء طلبك.'],
    en: ['Order cancelled', 'Your order was cancelled.'],
  },
  // Restaurants with the SAREE3 restaurant app answer each order themselves.
  R_ACCEPTED: {
    ar: ['المطعم قبل طلبك 👨‍🍳', 'عم يحضّروه هلّق، بيجهز بحدود {m} دقيقة. عم ندوّر على كابتن.'],
    en: ['The restaurant accepted your order 👨‍🍳', 'They are preparing it now, ready in about {m} min. Finding a captain.'],
  },
  R_READY: {
    ar: ['طلبك جاهز 🛍️', 'الطلب جاهز بالمطعم والكابتن رح ياخدو.'],
    en: ['Your order is ready 🛍️', 'It is packed at the restaurant for the captain.'],
  },
};

// A restaurant that answers in the app: the order waits for it first.
const WAITING_PLACED = {
  ar: ['وصل طلبك للمطعم 👌', 'ناطرين المطعم يأكّد الطلب، ومنخبّرك فوراً.'] as [string, string],
  en: ['Your order reached the restaurant 👌', 'Waiting for the restaurant to confirm it. We will tell you right away.'] as [string, string],
};
const REJECTED = {
  ar: ['المطعم ما قدر ياخد طلبك 😔', 'اعتذر المطعم عن الطلب{r}. فيك تطلب من مكان تاني.'] as [string, string],
  en: ['The restaurant could not take your order 😔', 'The restaurant declined the order{r}. You can order from another place.'] as [string, string],
};

// The captain hears every step too (their own taps confirm, the customer's cancel warns them).
const DRIVER_COPY: Copy = {
  ASSIGNED: {
    ar: ['الطلب صار إلك ✅', 'روح عنقطة الاستلام. التفاصيل بالتطبيق.'],
    en: ['The order is yours ✅', 'Head to the pickup point. Details are in the app.'],
  },
  ARRIVED: {
    ar: ['سجّلنا إنك وصلت 📍', 'الزبون عرف إنك ناطر.'],
    en: ['Arrival noted 📍', 'The customer knows you are waiting.'],
  },
  PICKED_UP: {
    ar: ['تم الاستلام 🛵', 'الزبون عرف إن الطلب بالطريق. انتبه عالطريق.'],
    en: ['Picked up 🛵', 'The customer knows it is on the way. Ride safe.'],
  },
  NEAR: {
    ar: ['قرّبت 📍', 'بلّغنا الزبون إنك قريب.'],
    en: ['Almost there 📍', 'We told the customer you are close.'],
  },
  COMPLETED: {
    ar: ['تم التوصيل 🎉', 'يعطيك العافية! الطلب انسجّل.'],
    en: ['Delivered 🎉', 'Well done! The order is recorded.'],
  },
  CANCELLED: {
    ar: ['انلغى الطلب ❌', 'وقّف هالتوصيلة، الطلب انلغى.'],
    en: ['Order cancelled ❌', 'Stop this delivery, the order was cancelled.'],
  },
  R_READY: {
    ar: ['الطلب جاهز بالمطعم 🛍️', 'المطعم جهّز الطلب، روح استلمو.'],
    en: ['The order is ready 🛍️', 'The restaurant packed it. Go and collect it.'],
  },
};

// What the restaurant's staff see on each step (their own taps — accept / ready — aren't echoed).
const RESTAURANT_STEP: Record<string, [string, string]> = {
  PLACED: ['🆕 طلب جديد', '🆕 New order'],
  ASSIGNED: ['🏍️ كابتن قبل الطلب', '🏍️ Captain accepted'],
  ARRIVED: ['📍 الكابتن وصل لعندكن', '📍 Captain is at your door'],
  PICKED_UP: ['🛵 الكابتن استلم الطلب', '🛵 Captain picked it up'],
  COMPLETED: ['🎉 انسلّم الطلب للزبون', '🎉 Delivered to the customer'],
  CANCELLED: ['❌ انلغى الطلب', '❌ Order cancelled'],
};

const COPY: Copy = {
  R_ACCEPTED: { ar: ['', ''], en: ['', ''] },
  R_READY: { ar: ['', ''], en: ['', ''] },
  PLACED: {
    ar: ['وصلنا طلبك 👌', 'عم ندوّر على أقرب كابتن لعندك.'],
    en: ['We got your order 👌', 'Finding the nearest captain for you.'],
  },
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
  NEAR: {
    ar: ['الكابتن قرّب 📍', 'طلبك صار قريب، دقيقة أو دقيقتين وبيوصل.'],
    en: ['Almost there 📍', 'Your order is a minute or two away.'],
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

// What the admins see: [Arabic, English].
const ADMIN_STEP: Record<string, [string, string]> = {
  PLACED: ['🆕 طلب جديد', '🆕 New order'],
  R_ACCEPTED: ['👨‍🍳 المطعم قبل الطلب', '👨‍🍳 Restaurant accepted'],
  R_READY: ['🛍️ الطلب جاهز بالمطعم', '🛍️ Ready at the restaurant'],
  ASSIGNED: ['✅ كابتن قبل الطلب', '✅ Captain accepted'],
  PICKED_UP: ['🛵 تم الاستلام', '🛵 Picked up'],
  COMPLETED: ['🎉 تم التوصيل', '🎉 Delivered'],
  CANCELLED: ['❌ انلغى الطلب', '❌ Order cancelled'],
};
const SERVICE_NAME: Record<string, [string, string]> = {
  PICKUP_DROPOFF: ['توصيل غرض', 'Package'],
  STORE_ORDER: ['طلب من محل', 'Store order'],
  URGENT: ['مشوار موتو', 'Moto ride'],
};

Deno.serve(async (req) => {
  if (!isServiceCall(req)) return json({ error: 'unauthorized' }, 401);

  const { order_id, status, arrived, swap_status } = await req.json();
  if (status === 'SWAP' || status === 'SWAP_ANSWER') return json(await notifySwap(order_id, status, swap_status));
  if (status === 'PREORDER' || status === 'PREORDER_TODAY') return json(await notifyPreorder(order_id, status));
  const key = arrived && status === 'ASSIGNED' ? 'ARRIVED' : status;
  if (!COPY[key]) return json({ skipped: key });

  const supabase = adminClient();
  const { data: order } = await supabase
    .from('orders').select('id, client_id, driver_id, service_type, restaurant_id, booked_contact_id, tracking_token, store_name, package_notes, item_price_lbp, food_discount_lbp, pickup_address, dropoff_address, total_lbp, payment_method, booked_via, restaurant_status, prep_minutes, cancel_reason, cancel_note').eq('id', order_id).single();
  if (!order) return json({ error: 'order not found' }, 404);
  const base = (order.service_type === 'URGENT' ? RIDE_COPY : order.restaurant_id ? STORE_COPY : COPY)[key];
  if (!base) return json({ skipped: key });
  const rejected = key === 'CANCELLED' && order.cancel_reason === 'RESTAURANT_REJECTED';
  const fill = (pair: [string, string], ar: boolean): [string, string] => [
    pair[0],
    pair[1].replace('{m}', String(order.prep_minutes ?? 15))
      .replace('{r}', order.cancel_note ? (ar ? `: «${order.cancel_note}»` : `: "${order.cancel_note}"`) : ''),
  ];
  const pick = key === 'PLACED' && order.restaurant_status === 'WAITING' ? WAITING_PLACED : rejected ? REJECTED : base;
  const copy = { ar: fill(pick.ar, true), en: fill(pick.en, false) };
  // WhatsApp bookings already get a confirmation in the chat when they order.
  const wa = order.booked_contact_id && key !== 'PLACED' ? await whatsappBooker(supabase, order, key, copy) : null;
  // Restaurants without the app hear about the order on WhatsApp when a captain accepts it;
  // restaurants with the app get every step as a push instead (below).
  const restaurant = key === 'ASSIGNED' && order.service_type === 'STORE_ORDER' && !order.restaurant_status
    ? await whatsappRestaurant(supabase, order) : null;
  const restaurantPush = order.restaurant_id && RESTAURANT_STEP[key] && !rejected
    ? await pushRestaurant(supabase, order, key) : null;
  // A WhatsApp copy of every new or cancelled order for the owner (app_settings.team_copy_whatsapp).
  if (key === 'PLACED' || key === 'CANCELLED') await teamOrderCopy(supabase, order, key);

  const [{ data: tokens }, { data: profile }] = await Promise.all([
    supabase.from('push_tokens').select('token').eq('user_id', order.client_id),
    supabase.from('profiles').select('language').eq('id', order.client_id).single(),
  ]);

  const [title, body] = profile?.language === 'en' ? copy.en : copy.ar;
  const results = await sendExpoPush(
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
  // Same step to the captain on the order (their own language).
  if (order.driver_id && DRIVER_COPY[key]) {
    const [{ data: dTokens }, { data: dProfile }] = await Promise.all([
      supabase.from('push_tokens').select('token').eq('user_id', order.driver_id),
      supabase.from('profiles').select('language').eq('id', order.driver_id).single(),
    ]);
    const [dTitle, dBody] = dProfile?.language === 'en' ? DRIVER_COPY[key].en : DRIVER_COPY[key].ar;
    const dResults = await sendExpoPush(
      supabase,
      (dTokens ?? []).map((t) => ({
        to: t.token,
        title: dTitle,
        body: dBody,
        channelId: 'orders',
        sound: 'default',
        data: { type: 'DRIVER_ORDER_STATUS', orderId: order_id, status: key },
      })),
    );
    (results as unknown[]).push(...(dResults as unknown[]));
  }

  // The admins (SAREE3 team) get a push for every new order and each main step, without opening the app.
  let adminPush: { devices: number; sent: number } | null = null;
  if (ADMIN_STEP[key]) {
    const { data: admins } = await supabase.from('profiles').select('id, language').eq('role', 'admin');
    const adminIds = (admins ?? []).map((a) => a.id).filter((id) => id !== order.client_id && id !== order.driver_id);
    if (adminIds.length) {
      const [{ data: aTokens }, { data: people }] = await Promise.all([
        supabase.from('push_tokens').select('token, user_id').in('user_id', adminIds),
        supabase.from('profiles').select('id, full_name').in('id', [order.client_id, order.driver_id].filter(Boolean)),
      ]);
      const nameOf = (id: string | null) => (people ?? []).find((p) => p.id === id)?.full_name?.trim() || '';
      const ref = String(order.id).slice(0, 6).toUpperCase();
      const lang = new Map((admins ?? []).map((a) => [a.id, a.language]));
      const aResults = await sendExpoPush(
        supabase,
        (aTokens ?? []).map((t) => {
          const ar = lang.get(t.user_id) !== 'en';
          const kind = SERVICE_NAME[order.service_type]?.[ar ? 0 : 1] ?? '';
          const what = [kind, order.store_name?.trim()].filter(Boolean).join(' · ');
          const who = [nameOf(order.client_id), order.driver_id ? `🏍️ ${nameOf(order.driver_id)}` : ''].filter(Boolean).join(' · ');
          return {
            to: t.token,
            title: `${ADMIN_STEP[key][ar ? 0 : 1]} · #${ref}`,
            body: [what, who].filter(Boolean).join('\n') || (ar ? 'افتح الطلب' : 'Open the order'),
            channelId: 'orders',
            sound: 'default',
            data: { type: 'ADMIN_ORDER', orderId: order_id, status: key },
          };
        }),
      );
      const aTickets = (aResults as Array<{ data?: Array<{ status: string }> }>).flatMap((r) => r.data ?? []);
      adminPush = { devices: aTokens?.length ?? 0, sent: aTickets.filter((t) => t.status === 'ok').length };
    }
  }

  // Report what Expo said, so a failed push shows up in net._http_response (and the logs).
  const tickets = (results as Array<{ data?: Array<{ status: string; message?: string; details?: { error?: string } }> }>)
    .flatMap((r) => r.data ?? []);
  const push = {
    devices: tokens?.length ?? 0,
    sent: tickets.filter((t) => t.status === 'ok').length,
    errors: tickets.filter((t) => t.status !== 'ok').map((t) => t.details?.error ?? t.message ?? 'error'),
  };
  if (push.errors.length) console.error('notify-status push errors', order_id, key, push.errors);
  return json({ ok: true, key, push, adminPush, restaurantPush, wa, restaurant });
});

/** Every step of a restaurant's order, to the people who run it in the restaurant app. */
async function pushRestaurant(supabase: any, order: any, key: string) {
  const { data: staff } = await supabase.from('restaurant_staff').select('profile_id').eq('restaurant_id', order.restaurant_id);
  const ids = (staff ?? []).map((s: any) => s.profile_id);
  if (!ids.length) return { devices: 0 };
  const [{ data: tokens }, { data: people }, { data: driver }] = await Promise.all([
    supabase.from('push_tokens').select('token, user_id').in('user_id', ids),
    supabase.from('profiles').select('id, language').in('id', ids),
    order.driver_id ? supabase.from('profiles').select('full_name').eq('id', order.driver_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const lang = new Map((people ?? []).map((p: any) => [p.id, p.language]));
  const ref = String(order.id).slice(0, 6).toUpperCase();
  const items = String(order.package_notes ?? '').split(/\n+/).map((l) => l.trim()).filter(Boolean).join(' · ').slice(0, 160);
  const captain = firstName(driver?.full_name);
  const res = await sendExpoPush(
    supabase,
    (tokens ?? []).map((t: any) => {
      const ar = lang.get(t.user_id) !== 'en';
      const body = key === 'PLACED'
        ? `${items || (ar ? 'طلب جديد' : 'New order')}\n${lbp(Number(order.item_price_lbp ?? 0), ar ? 'ar' : 'en')} · ${ar ? 'اقبل أو ارفض بالتطبيق' : 'Accept or reject in the app'}`
        : [items, captain && (key === 'ASSIGNED' || key === 'ARRIVED') ? `🏍️ ${captain}` : ''].filter(Boolean).join('\n');
      return {
        to: t.token,
        title: `${RESTAURANT_STEP[key][ar ? 0 : 1]} · #${ref}`,
        body: body || (ar ? 'افتح الطلب' : 'Open the order'),
        channelId: 'orders',
        sound: 'default',
        data: { type: 'RESTAURANT_ORDER', orderId: order.id, status: key },
      };
    }),
  );
  const tickets = (res as Array<{ data?: Array<{ status: string }> }>).flatMap((r) => r.data ?? []);
  return { devices: tokens?.length ?? 0, sent: tickets.filter((t) => t.status === 'ok').length };
}

async function teamOrderCopy(supabase: any, order: any, key: string) {
  const { data: client } = order.client_id
    ? await supabase.from('profiles').select('full_name, phone_number').eq('id', order.client_id).maybeSingle()
    : { data: null };
  const ref = String(order.id).slice(0, 6).toUpperCase();
  const kind = ({ PICKUP_DROPOFF: 'توصيل غرض', STORE_ORDER: 'طلب من محل', URGENT: 'مشوار موتو' } as Record<string, string>)[order.service_type] ?? order.service_type;
  const title = key === 'PLACED' ? `🆕 طلب جديد #${ref} · ${kind}` : `❌ انلغى الطلب #${ref}`;
  const details = [
    order.store_name ? `من ${order.store_name}` : `من ${order.pickup_address ?? '-'}`,
    `إلى ${order.dropoff_address ?? '-'}`,
    order.package_notes ? `الطلب: ${String(order.package_notes).replace(/\s+/g, ' ').slice(0, 300)}` : '',
    `الزبون: ${client?.full_name ?? '-'}${client?.phone_number ? ` ${client.phone_number}` : ''}`,
    `المجموع: ${lbp(Number(order.total_lbp ?? 0), 'ar')} · ${order.payment_method ?? ''}`,
    order.booked_via === 'whatsapp' ? 'انحجز عالواتساب 76' : '',
  ].filter(Boolean).join(' · ');
  await copyToTeam(supabase, title, details);
}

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
  if (priv?.recipient_contact_id === contact.id && key !== 'ARRIVED' && key !== 'NEAR') return 'recipient_gets_it';
  if (!windowOpen(contact.last_inbound_at)) return 'window_closed';

  const ar = contact.language !== 'en';
  const [title, body] = ar ? copy.ar : copy.en;
  const ref = String(order.id).slice(0, 6).toUpperCase();
  const captain = firstName(driver?.full_name);
  const lines = [`*${title}*`, body];
  if (captain && (key === 'ASSIGNED' || key === 'ARRIVED')) lines.push(ar ? `الكابتن: ${captain}` : `Captain: ${captain}`);
  if (['ASSIGNED', 'ARRIVED', 'PICKED_UP', 'NEAR'].includes(key)) lines.push(`${ar ? 'تتبّع' : 'Track'}: ${settings?.tracking_base_url}?t=${order.tracking_token}`);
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
    .select('id, phone, last_inbound_at')
    .single();
  if (error || !contact) return `contact: ${error?.message}`;

  const { data: driver } = order.driver_id
    ? await supabase.from('profiles').select('full_name').eq('id', order.driver_id).maybeSingle()
    : { data: null };
  // Template values can't hold line breaks: one line, items separated by " · ".
  let items = String(order.package_notes ?? '').split(/\n+/).map((l) => l.trim()).filter(Boolean).join(' · ').slice(0, 850) || '-';
  // First-order offer: the total below is already the discounted price the captain pays.
  const off = Number(order.food_discount_lbp ?? 0);
  if (off > 0) items += ` · 🎁 خصم أول طلب: −${lbp(off, 'ar')} (المبلغ تحت بعد الخصم)`;
  const total = lbp(Number(order.item_price_lbp ?? 0), 'ar');
  const ref = String(order.id).slice(0, 6).toUpperCase();
  const r = await sendTemplateLogged(supabase, contact, 'saree3_restaurant_order', 'ar', [ref, items, total, firstName(driver?.full_name) || 'سريع'], {
    order_id: order.id,
  });
  if (r.error) {
    console.error(`notify-status: restaurant WhatsApp to ${phone} failed: ${r.error}`);
    // The template was refused (e.g. not approved in Arabic). If the restaurant wrote to us in the
    // last 24 hours, a normal message still goes through, so the kitchen isn't left without the order.
    if (windowOpen(contact.last_inbound_at)) {
      const t = await sendTextLogged(supabase, contact,
        `طلب جديد من سريع 🛵\nرقم الطلب: ${ref}\nالطلب: ${items}\nالمجموع: ${total}\nالكابتن ${firstName(driver?.full_name) || 'سريع'} جايي ياخدو، بلّشوا تحضّروه`,
        { order_id: order.id, author: 'system' });
      if (t.id) return 'sent as text (template failed)';
    }
  }
  return r.error ? `failed: ${r.error}` : 'sent';
}

/**
 * Item swaps. SWAP: the captain says something is sold out — the customer is
 * asked (or told, when their "if unavailable" choice already decided it).
 * SWAP_ANSWER: the customer chose — the captain is told.
 */
async function notifySwap(orderId: string, kind: 'SWAP' | 'SWAP_ANSWER', swapStatus: string) {
  const supabase = adminClient();
  const { data: order } = await supabase.from('orders').select('id, client_id, driver_id').eq('id', orderId).single();
  if (!order) return { error: 'order not found' };
  const to = kind === 'SWAP' ? order.client_id : order.driver_id;
  if (!to) return { skipped: 'nobody' };
  const { data: sub } = await supabase
    .from('order_substitutions').select('missing, replacement, status')
    .eq('order_id', orderId).order('id', { ascending: false }).limit(1).maybeSingle();
  const [{ data: tokens }, { data: profile }] = await Promise.all([
    supabase.from('push_tokens').select('token').eq('user_id', to),
    supabase.from('profiles').select('language').eq('id', to).single(),
  ]);
  const en = profile?.language === 'en';
  const item = sub?.missing ?? '';
  const swap = sub?.replacement ?? '';
  let title: string;
  let body: string;
  if (kind === 'SWAP' && swapStatus === 'PENDING') {
    title = en ? 'An item is not available 🔄' : 'في غرض مش متوفر 🔄';
    body = swap
      ? (en ? `${item} → ${swap}? Open your order to choose.` : `${item} ← ${swap}؟ فوت ع طلبك واختار.`)
      : (en ? `${item} is sold out. Open your order to choose.` : `${item} خالص. فوت ع طلبك واختار.`);
  } else if (kind === 'SWAP') {
    title = en ? 'Your order was updated' : 'انعدّل طلبك';
    body = swap ? `${item} → ${swap}` : (en ? `${item} removed (sold out)` : `${item} انشال (خالص)`);
  } else {
    title = swapStatus === 'ACCEPTED' ? (en ? 'Customer said yes ✅' : 'الزبون وافق ✅') : (en ? 'Remove the item ❌' : 'شيل الغرض ❌');
    body = swapStatus === 'ACCEPTED' ? `${item} → ${swap}` : item;
  }
  await sendExpoPush(
    supabase,
    (tokens ?? []).map((t) => ({
      to: t.token, title, body, channelId: 'orders', sound: 'default',
      data: { type: kind, orderId },
    })),
  );
  return { ok: true };
}

/**
 * Pre-orders: the place hears about it as soon as it is booked, and again the morning of the day it is due,
 * so it can prepare for the customer's time and accept it. The captain is only called once it accepted.
 */
async function notifyPreorder(orderId: string, kind: 'PREORDER' | 'PREORDER_TODAY') {
  const supabase = adminClient();
  const { data: order } = await supabase
    .from('orders').select('id, restaurant_id, status, scheduled_for, package_notes, item_price_lbp').eq('id', orderId).single();
  if (!order || !order.restaurant_id || order.status !== 'SCHEDULED' || !order.scheduled_for) return { skipped: kind };
  const { data: staff } = await supabase.from('restaurant_staff').select('profile_id').eq('restaurant_id', order.restaurant_id);
  const ids = (staff ?? []).map((x: any) => x.profile_id);
  if (!ids.length) return { devices: 0 };
  const [{ data: tokens }, { data: people }] = await Promise.all([
    supabase.from('push_tokens').select('token, user_id').in('user_id', ids),
    supabase.from('profiles').select('id, language').in('id', ids),
  ]);
  const lang = new Map((people ?? []).map((p: any) => [p.id, p.language]));
  const ref = String(order.id).slice(0, 6).toUpperCase();
  const items = String(order.package_notes ?? '').split(/\n+/).map((l: string) => l.trim()).filter(Boolean).join(' · ').slice(0, 140);
  const when = (ar: boolean) => new Date(order.scheduled_for).toLocaleString(ar ? 'ar-LB' : 'en-GB', {
    timeZone: 'Asia/Beirut', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
  const res = await sendExpoPush(
    supabase,
    (tokens ?? []).map((t: any) => {
      const ar = lang.get(t.user_id) !== 'en';
      const head = kind === 'PREORDER_TODAY' ? (ar ? '🕒 طلب مسبق لليوم' : '🕒 Pre-order for today') : (ar ? '🕒 طلب مسبق جديد' : '🕒 New pre-order');
      return {
        to: t.token,
        title: `${head} · #${ref}`,
        body: `${when(ar)}\n${items || (ar ? 'افتح الطلب' : 'Open the order')}\n${lbp(Number(order.item_price_lbp ?? 0), ar ? 'ar' : 'en')}`,
        channelId: 'orders',
        sound: 'default',
        data: { type: 'RESTAURANT_ORDER', orderId: order.id, status: kind },
      };
    }),
  );
  const tickets = (res as Array<{ data?: Array<{ status: string }> }>).flatMap((r) => r.data ?? []);
  return { devices: tokens?.length ?? 0, sent: tickets.filter((t) => t.status === 'ok').length };
}
