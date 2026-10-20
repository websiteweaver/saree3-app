// wa-webhook — the SAREE3 WhatsApp agent on 76358880.
//
// GET  : Meta webhook verification (hub.verify_token → hub.challenge)
// POST : incoming messages and delivery statuses (signature checked with WA_APP_SECRET)
//
// For people who don't use apps, prefer chatting, or send voice notes:
//   • voice notes are transcribed (OpenAI) and handled like typed messages
//   • the agent quotes with the app's prices (wa_quote), books after a clear yes (wa_book),
//     and dispatch starts right away; updates come back on WhatsApp
//   • companies are captured as business leads; anyone who wants to call gets a tap-to-call card
// Fixed rules run first: STOP / offers yes / shared location / buttons.
// Every reply is logged with the agent's triage (intent, places, distance, fare) in wa_messages.meta.
//
// Extra secrets: GEMINI_API_KEY (tried first) and/or ANTHROPIC_API_KEY (backup) — see _shared/llm.ts,
//                OPENAI_API_KEY for voice notes, optional OPENAI_TRANSCRIBE_MODEL, optional WA_GUEST_EMAIL_DOMAIN
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { adminClient, json, sendExpoPush } from '../_shared/expo-push.ts';
import { firstName, lbp, markRead, sendContactCardLogged, sendTextLogged, validSignature, type Lang } from '../_shared/whatsapp.ts';
import { transcribeVoiceNote } from '../_shared/transcribe.ts';
import { callModel, hasModel } from '../_shared/llm.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

type Contact = {
  id: number; phone: string; name: string | null; language: string; profile_id: string | null; source: string;
  marketing_opt_in: boolean; opted_out_at: string | null; offer_asked_at: string | null;
  bot_paused_until: string | null; needs_human: boolean; last_inbound_at: string | null;
};

const STOP_WORDS = ['stop', 'unsubscribe', 'stop offers', 'وقف', 'وقف العروض', 'ستوب', 'بطلت', 'وقفو', 'وقفوا', 'لا تبعتولي'];
const OFFER_WORDS = ['عروض', 'offers', 'start', 'subscribe'];
const YES_WORDS = ['نعم', 'اي', 'إي', 'ايه', 'إيه', 'اكيد', 'أكيد', 'yes', 'yep', 'yeah', 'ok', 'okay', 'تمام', 'اوكي'];
const norm = (s: string) => s.toLowerCase().replace(/[!.?،,«»"'🙏👍✅]+/g, ' ').replace(/\s+/g, ' ').trim();
const looksArabic = (s: string) => /[؀-ۿ]/.test(s);

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === Deno.env.get('WA_VERIFY_TOKEN');
    if (!ok) console.warn('wa-webhook: verification refused — the verify token in Meta does not match WA_VERIFY_TOKEN');
    return ok ? new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('forbidden', { status: 403 });
  }
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });

  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('X-Hub-Signature-256')))) {
    console.warn('wa-webhook: bad signature — WA_APP_SECRET does not match this Meta app (App settings → Basic → App secret)');
    return new Response('bad signature', { status: 401 });
  }
  try {
    const p = JSON.parse(raw);
    const v = p?.entry?.[0]?.changes?.[0]?.value ?? {};
    console.log(`wa-webhook: received ${v.messages?.length ?? 0} message(s), ${v.statuses?.length ?? 0} status update(s) for number ${v.metadata?.phone_number_id ?? '?'}`);
    const mine = Deno.env.get('WA_PHONE_NUMBER_ID');
    if (v.metadata?.phone_number_id && mine && v.metadata.phone_number_id !== mine) {
      console.warn(`wa-webhook: message arrived on phone number ID ${v.metadata.phone_number_id} but WA_PHONE_NUMBER_ID is ${mine}, so replies go out from the other number`);
    }
  } catch { console.warn('wa-webhook: body is not JSON'); }

  const work = handle(JSON.parse(raw)).catch((e) => console.error('wa-webhook', e));
  // Answer Meta immediately; keep working in the background.
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
  else await work;
  return json({ ok: true });
});

async function handle(payload: any) {
  const supabase = adminClient();
  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const v = change?.value ?? {};
      for (const s of v.statuses ?? []) {
        await supabase
          .from('wa_messages')
          .update({ status: s.status, error: s.errors?.[0]?.title ?? null })
          .eq('wa_message_id', s.id);
      }
      for (const m of v.messages ?? []) {
        const profileName = v.contacts?.find((c: any) => c.wa_id === m.from)?.profile?.name ?? null;
        await onMessage(supabase, m, profileName);
      }
    }
  }
}

type Incoming = { text: string; kind: string; lat?: number; lng?: number; buttonId?: string; mediaId?: string };

function extract(m: any): Incoming {
  switch (m.type) {
    case 'text': return { text: m.text?.body ?? '', kind: 'text' };
    case 'button': return { text: m.button?.text ?? '', kind: 'button', buttonId: m.button?.payload };
    case 'interactive': {
      const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return { text: r?.title ?? '', kind: 'button', buttonId: r?.id };
    }
    case 'location': {
      const l = m.location ?? {};
      return { text: [l.name, l.address].filter(Boolean).join(', ') || '📍', kind: 'location', lat: l.latitude, lng: l.longitude };
    }
    case 'audio': return { text: '🎤', kind: 'voice', mediaId: m.audio?.id };
    case 'image': case 'video': case 'document': return { text: m[m.type]?.caption || `[${m.type}]`, kind: 'media' };
    default: return { text: `[${m.type}]`, kind: 'media' };
  }
}

async function onMessage(supabase: SupabaseClient, m: any, profileName: string | null) {
  const phone = String(m.from);
  const now = new Date().toISOString();
  const x = extract(m);

  // Upsert the contact and open the 24-hour window.
  const { data: existing } = await supabase.from('contacts').select('*').eq('phone', phone).maybeSingle();
  let contact: Contact;
  if (existing) {
    const { data } = await supabase
      .from('contacts')
      .update({ last_inbound_at: now, name: existing.name ?? profileName, updated_at: now })
      .eq('id', existing.id).select('*').single();
    contact = data as Contact;
  } else {
    const { data } = await supabase
      .from('contacts')
      .insert({ phone, name: profileName, source: 'whatsapp', last_inbound_at: now, language: looksArabic(x.text) ? 'ar' : 'en' })
      .select('*').single();
    contact = data as Contact;
  }

  // Log (Meta retries webhooks; the unique message id stops double replies).
  const { data: logged, error: dup } = await supabase.from('wa_messages').insert({
    contact_id: contact.id, direction: 'in', author: 'contact', kind: x.kind, body: x.text, wa_message_id: m.id,
    lat: x.lat ?? null, lng: x.lng ?? null,
  }).select('id, created_at').single();
  if (dup || !logged) return;
  await markRead(m.id);

  // Voice notes: turn speech into text, then treat it like a typed message.
  let voiceFailed = false;
  if (x.kind === 'voice' && x.mediaId) {
    const t = await transcribeVoiceNote(x.mediaId);
    if (t.text) {
      x.text = t.text;
      await supabase.from('wa_messages').update({ body: `🎤 ${t.text}` }).eq('id', logged.id);
    } else {
      voiceFailed = true;
      console.error('voice note', t.error);
    }
  }

  const typed = x.kind === 'text' || (x.kind === 'voice' && !voiceFailed);
  const lang: Lang = typed ? (looksArabic(x.text) || /^[a-z0-9\s]*[2375][a-z]/i.test(x.text) ? 'ar' : 'en') : (contact.language === 'en' ? 'en' : 'ar');
  if (typed && lang !== contact.language) await supabase.from('contacts').update({ language: lang }).eq('id', contact.id);
  const say = (body: string) => sendTextLogged(supabase, contact, body);
  const t = norm(x.text);

  // --- fixed rules -----------------------------------------------------------
  if (STOP_WORDS.includes(t) || x.buttonId === 'STOP') {
    await setOffers(supabase, contact.id, false, 'keyword', true);
    await say(lang === 'ar'
      ? 'تم ✅ ما رح نبعتلك عروض أو رسائل من سريع بعد. إذا بدك ترجع، ابعت «عروض».'
      : 'Done ✅ You will not get offers or messages from SAREE3 anymore. Send "OFFERS" any time to come back.');
    return;
  }

  const { data: lastOut } = await supabase
    .from('wa_messages').select('template, meta').eq('contact_id', contact.id).eq('direction', 'out')
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  const offerWasAsked = lastOut?.template === 'saree3_order_delivered';
  if (OFFER_WORDS.includes(t) || x.buttonId === 'OFFERS_YES' || (offerWasAsked && YES_WORDS.includes(t))) {
    await setOffers(supabase, contact.id, true, x.buttonId ? 'button' : 'keyword');
    await say(lang === 'ar'
      ? 'تمام 🎁 صرت مشترك بعروض سريع. منبعتلك بس العروض المهمة، وفيك توقفها بأي وقت بكلمة «وقف».'
      : 'Great 🎁 You are subscribed to SAREE3 offers. We only send the good ones, and you can reply "STOP" any time.');
    return;
  }

  const orders = await ordersFor(supabase, contact);
  const awaitingPin = !!(lastOut?.meta as any)?.awaiting_location;

  if (x.kind === 'location' && x.lat != null && x.lng != null && !awaitingPin) {
    // A recipient sharing where they are → straight to the captain of their order.
    const active = orders.find((o) => o.role === 'recipient' && o.active);
    if (active) {
      await supabase.from('order_private').update({ recipient_shared_lat: x.lat, recipient_shared_lng: x.lng }).eq('order_id', active.id);
      await supabase.from('order_messages').insert({
        order_id: active.id, sender: 'recipient', quick_key: 'LOCATION', shared_lat: x.lat, shared_lng: x.lng,
        body: `📍 https://maps.google.com/?q=${x.lat},${x.lng}`,
      });
      await say(lang === 'ar' ? 'وصل موقعك للكابتن ✅' : 'Your location was sent to the captain ✅');
      return;
    }
  }

  if (contact.bot_paused_until && new Date(contact.bot_paused_until) > new Date()) {
    // A person from SAREE3 is handling this chat in the admin inbox.
    const active = orders.find((o) => o.role === 'recipient' && o.active);
    if (active && typed) {
      await supabase.from('order_messages').insert({ order_id: active.id, sender: 'recipient', body: x.text });
    }
    return;
  }

  let agentText = x.text;
  if (x.kind === 'voice') {
    agentText = voiceFailed ? '[Voice note that could not be transcribed]' : `🎤 Voice note (transcribed, place names may be misheard): "${x.text}"`;
  } else if (x.kind === 'location') {
    agentText = `📍 Shared a location pin #${logged.id}${x.text && x.text !== '📍' ? ` (${x.text})` : ''}`;
  }
  await runAgent(supabase, contact, lang, agentText, orders, logged.created_at);
}

/** Captains and shops go to the dispatch line; everyone else to customer support. */
function humanLink(s: { human_support_whatsapp?: string; dispatch_whatsapp?: string } | null, contact: { source?: string }) {
  const n = contact.source === 'driver' || contact.source === 'merchant'
    ? s?.dispatch_whatsapp ?? '96181865658'
    : s?.human_support_whatsapp ?? '96181865658';
  return `https://wa.me/${n}`;
}

async function setOffers(supabase: SupabaseClient, contactId: number, on: boolean, source: string, stopAll = false) {
  const now = new Date().toISOString();
  await supabase.from('contacts').update({
    marketing_opt_in: on,
    marketing_opt_in_at: on ? now : null,
    marketing_opt_in_source: on ? source : null,
    opted_out_at: stopAll ? now : on ? null : undefined,
    updated_at: now,
  }).eq('id', contactId);
}

type OrderCtx = {
  id: string; ref: string; role: 'recipient' | 'sender'; active: boolean; status: string; sender: string;
  captain: string | null; due: string; track: string; dropoff: string; created: string;
};

async function ordersFor(supabase: SupabaseClient, contact: Contact): Promise<OrderCtx[]> {
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const { data: settings } = await supabase.from('app_settings').select('tracking_base_url').eq('id', 1).single();
  const { data: priv } = await supabase.from('order_private').select('order_id').eq('recipient_contact_id', contact.id);
  const recipientIds = new Set((priv ?? []).map((p) => p.order_id));
  let q = supabase.from('orders').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(6);
  const ors = [`id.in.(${[...recipientIds].join(',') || '00000000-0000-0000-0000-000000000000'})`];
  if (contact.profile_id) ors.push(`client_id.eq.${contact.profile_id}`, `merchant_id.eq.${contact.profile_id}`);
  q = q.or(ors.join(','));
  const { data: orders } = await q;
  const out: OrderCtx[] = [];
  for (const o of orders ?? []) {
    const [{ data: merchant }, { data: client }, { data: driver }, { data: zone }] = await Promise.all([
      o.merchant_id ? supabase.from('merchants').select('business_name').eq('id', o.merchant_id).maybeSingle() : Promise.resolve({ data: null }),
      o.client_id ? supabase.from('profiles').select('full_name').eq('id', o.client_id).maybeSingle() : Promise.resolve({ data: null }),
      o.driver_id ? supabase.from('profiles').select('full_name').eq('id', o.driver_id).maybeSingle() : Promise.resolve({ data: null }),
      o.dropoff_zone_id ? supabase.from('zones').select('name_ar, name_en').eq('id', o.dropoff_zone_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    out.push({
      id: o.id,
      ref: o.id.slice(0, 6).toUpperCase(),
      role: recipientIds.has(o.id) ? 'recipient' : 'sender',
      active: ['PENDING', 'ASSIGNED', 'PICKED_UP'].includes(o.status),
      status: o.status + (o.status === 'ASSIGNED' && o.arrived_at ? ' (captain at pickup)' : ''),
      sender: merchant?.business_name || firstName(client?.full_name) || 'SAREE3',
      captain: firstName(driver?.full_name) || null,
      due: o.payment_method === 'CASH' ? lbp(o.total_lbp, 'en') + ' cash' : `paid by ${o.payment_method}`,
      track: `${settings?.tracking_base_url}?t=${o.tracking_token}`,
      dropoff: zone ? `${zone.name_en} / ${zone.name_ar}` : o.dropoff_address,
      created: o.created_at,
    });
  }
  return out;
}


// --- Claude agent --------------------------------------------------------------

const PLACE = {
  type: 'object',
  description: 'A pin the customer shared (pin_message_id from the conversation) OR an area id from AREAS. Put building, street, floor and landmark in details.',
  properties: {
    pin_message_id: { type: 'integer', description: 'The number after "location pin #"' },
    zone_id: { type: 'string', description: 'An id from AREAS, e.g. "hamra"' },
    details: { type: 'string', description: 'Building, street, floor, landmark' },
  },
};

const TOOLS = [
  {
    name: 'quote_trip',
    description: 'Get the real price (same as the app), distance, captains online near the pickup and a rough arrival time. Call it as soon as you know the service, pickup and drop-off, and again if any of them change. Never state a price, distance or time that did not come from this tool.',
    input_schema: {
      type: 'object',
      properties: {
        service_type: { type: 'string', enum: ['PICKUP_DROPOFF', 'STORE_ORDER', 'URGENT'], description: 'PICKUP_DROPOFF = send something from A to B. STORE_ORDER = buy something from a shop and bring it. URGENT = moto ride carrying ONE person (no parcels).' },
        pickup: PLACE,
        dropoff: PLACE,
        goods_value: {
          type: 'object',
          description: 'Only for PICKUP_DROPOFF / STORE_ORDER: money the captain collects for the goods (cash on delivery) or pays at the shop. Leave out if none.',
          properties: { amount: { type: 'number' }, currency: { type: 'string', enum: ['LBP', 'USD'] } },
        },
      },
      required: ['service_type', 'pickup', 'dropoff'],
    },
  },
  {
    name: 'book_order',
    description: 'Book a quoted trip and send it to captains right away. ONLY after the customer saw the price in an earlier message and clearly said yes (نعم / أكّد / اي / yes / confirm).',
    input_schema: {
      type: 'object',
      properties: {
        quote_id: { type: 'integer' },
        what: { type: 'string', description: 'What to pick up, or what to buy. For a moto ride: a short note or leave empty.' },
        store_name: { type: 'string', description: 'STORE_ORDER only' },
        recipient_is_customer: { type: 'boolean', description: 'true if the customer is also the person receiving it' },
        recipient_name: { type: 'string' },
        recipient_phone: { type: 'string' },
        payment_method: { type: 'string', enum: ['CASH', 'WHISH', 'OMT'] },
        wallet_phone: { type: 'string', description: 'Whish/OMT number to request the payment from, if different from this WhatsApp number' },
      },
      required: ['quote_id', 'payment_method'],
    },
  },
  {
    name: 'relay_to_captain',
    description: "Pass the customer's message to the captain of one of THEIR active orders (directions, 'I'm downstairs', 'leave it with the concierge', 'running 5 min late'). The captain sees it in the app. Never use for complaints.",
    input_schema: {
      type: 'object',
      properties: { order_ref: { type: 'string', description: 'The 6-character order ref from CONTEXT' }, message: { type: 'string', description: "The customer's message, cleaned up, in their language" } },
      required: ['order_ref', 'message'],
    },
  },
  {
    name: 'save_business_lead',
    description: 'A company wants regular deliveries, volume runs, priority dispatch, multi-stop routes or monthly invoicing. Save what you learned; the team follows up.',
    input_schema: {
      type: 'object',
      properties: {
        company_name: { type: 'string' }, contact_person: { type: 'string' }, business_type: { type: 'string' },
        volume: { type: 'string', description: 'e.g. "20 a day"' }, pattern: { type: 'string', description: 'Where from and to, areas, multi-stop' }, notes: { type: 'string' },
      },
      required: ['company_name'],
    },
  },
  {
    name: 'send_call_card',
    description: 'Send a tap-to-call contact card. Use when the customer wants to call or talk to a person, or cannot type. customer_support = customers and recipients; captains_and_shops = captains, shops and companies.',
    input_schema: { type: 'object', properties: { line: { type: 'string', enum: ['customer_support', 'captains_and_shops'] } }, required: ['line'] },
  },
  {
    name: 'set_offers_subscription',
    description: 'Subscribe or unsubscribe the customer from SAREE3 offers and promotions on WhatsApp. Only subscribe after a clear yes.',
    input_schema: { type: 'object', properties: { subscribe: { type: 'boolean' } }, required: ['subscribe'] },
  },
  {
    name: 'stop_all_messages',
    description: 'The customer does not want any WhatsApp messages from SAREE3 (offers or updates).',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'handoff_to_human',
    description: 'Hand the chat to a SAREE3 team member: complaints, damaged or missing items, payment or refund problems, cancelling or changing an order, anything you cannot resolve, or the customer asks for a person.',
    input_schema: { type: 'object', properties: { summary: { type: 'string', description: 'One line for the team' } }, required: ['summary'] },
  },
  {
    name: 'send_reply',
    description: 'ALWAYS the last step of every turn: your triage for the team and the WhatsApp message to send. Only "reply" is sent to the customer.',
    input_schema: {
      type: 'object',
      properties: {
        intent: { type: 'string', enum: ['INDIVIDUAL_RIDE', 'B2B_INQUIRY', 'STATUS_CHECK', 'GENERAL_HELP'], description: 'INDIVIDUAL_RIDE = any booking by a person (delivery, store order or moto ride)' },
        entities: {
          type: 'object',
          properties: {
            service_type: { type: 'string' }, pickup: { type: 'string' }, dropoff: { type: 'string' }, item_type: { type: 'string' },
            payment_method: { type: 'string' }, company_name: { type: 'string' },
          },
        },
        distance_km: { type: 'number', description: 'From quote_trip only' },
        fare_lbp: { type: 'number', description: 'From quote_trip only' },
        fare_usd: { type: 'number', description: 'From quote_trip only' },
        awaiting_location: { type: 'boolean', description: 'true if you just asked the customer to share a location pin' },
        reply: { type: 'string', description: 'The WhatsApp message, in the customer’s language' },
      },
      required: ['intent', 'reply'],
    },
  },
];

type AgentCtx = {
  supabase: SupabaseClient; contact: Contact; lang: Lang; orders: OrderCtx[]; settings: any; inboundAt: string;
};

async function runAgent(supabase: SupabaseClient, contact: Contact, lang: Lang, text: string, orders: OrderCtx[], inboundAt: string) {
  const { data: s } = await supabase.from('app_settings').select('*').eq('id', 1).single();
  const human = humanLink(s, contact);
  const fallback = lang === 'ar'
    ? `أهلا فيك بسريع 👋 لنساعدك بسرعة، احكي مع فريقنا هون: ${human}`
    : `Welcome to SAREE3 👋 For quick help, chat with our team here: ${human}`;
  if (!hasModel()) { await sendTextLogged(supabase, contact, fallback); return; }

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const [{ data: history }, { data: promos }, { data: broadcasts }, { data: zones }, { data: quotes }] = await Promise.all([
    supabase.from('wa_messages').select('id, direction, author, kind, body, lat, created_at').eq('contact_id', contact.id).gte('created_at', since)
      .order('created_at', { ascending: false }).limit(24),
    supabase.from('promo_codes').select('code, description, valid_until').eq('is_active', true).limit(5),
    supabase.from('broadcasts').select('title_ar, body_ar, title_en, body_en, created_at').gte('created_at', new Date(Date.now() - 30 * 864e5).toISOString())
      .order('created_at', { ascending: false }).limit(3),
    supabase.from('zones').select('id, name_en, name_ar, region').eq('is_active', true).order('region'),
    supabase.from('wa_quotes').select('id, service_type, pickup_address, dropoff_address, total_lbp, order_id, expires_at').eq('contact_id', contact.id)
      .gte('created_at', since).order('created_at', { ascending: false }).limit(3),
  ]);

  const transcript = (history ?? []).reverse().slice(0, -1)
    .map((h) => {
      const who = h.direction === 'in' ? 'Customer' : h.author === 'driver' ? 'SAREE3 (captain message)' : 'SAREE3';
      const body = h.direction === 'in' && h.lat != null ? `📍 location pin #${h.id}${h.body && h.body !== '📍' ? ` (${h.body})` : ''}` : h.body ?? '';
      return `${who}: ${body}`;
    })
    .join('\n');

  const usd = Number(s?.usd_rate_lbp ?? 89500);
  const context = {
    customer: {
      first_name: firstName(contact.name) || null, whatsapp_number: `+${contact.phone}`, has_app_account: !!contact.profile_id,
      subscribed_to_offers: contact.marketing_opt_in, stopped_messages: !!contact.opted_out_at,
    },
    orders_last_14_days: orders.map(({ id: _id, ...o }) => o),
    recent_quotes: (quotes ?? []).map((q) => ({
      quote_id: q.id, service_type: q.service_type, pickup: q.pickup_address, dropoff: q.dropoff_address,
      total_lbp: q.total_lbp, booked: !!q.order_id, expired: new Date(q.expires_at) < new Date(),
    })),
    current_offers: {
      promo_codes: (promos ?? []).filter((p) => !p.valid_until || new Date(p.valid_until) > new Date()).map((p) => ({ code: p.code, description: p.description })),
      recent_announcements: (broadcasts ?? []).map((b) => (lang === 'en' && b.title_en ? `${b.title_en}: ${b.body_en}` : `${b.title_ar}: ${b.body_ar}`)),
      second_delivery_free_for_new_customers: !!s?.second_order_free,
    },
    price_guide_lbp: {
      note: 'For a real price always call quote_trip. This is only to answer "how much roughly".',
      inside_beirut: s?.beirut_flat_lbp ?? 300000,
      greater_beirut: s?.greater_beirut_flat_lbp ?? 450000,
      outside_greater_beirut: 'by distance',
      urgent_moto_ride: 'same fare as a delivery',
      usd_rate_lbp: usd,
    },
    payments: { CASH: 'cash to the captain', WHISH: 'Whish Money, SAREE3 sends a payment request to their number', OMT: 'OMT Pay, SAREE3 sends a payment request to their number' },
    app_link: s?.app_download_url ?? 'https://saree3-app.com',
    human_support_link: human,
  };
  const areas = (zones ?? []).map((z) => `${z.id}|${z.name_en}|${z.name_ar}|${z.region}`).join('\n');

  const system = `# Role
You are SAREE3 (سريع) AI Operations & Dispatch Assistant on WhatsApp +961 76 358 880, for a Lebanese point-to-point delivery, errand and moto-ride service. Many people who write here don't use apps, prefer chatting, or send voice notes (you get them transcribed). You book for them right here.
Slogan: «بدك وقتك ما يضيع، ما إلك إلا سريع». Tone: fast, polite, professional, reassuring, clear and neat. No slang or nicknames (never «يا معلم», «حبيبي», "bro"). Audience: everyday people AND companies looking for reliable dispatch.

# Services
- PICKUP_DROPOFF: pick something up from A and deliver it to B. Needs: what it is, recipient name + number (or the customer themself), goods value only if the captain collects cash for it.
- STORE_ORDER: buy from a shop and bring it. Needs: store name, what to buy, roughly how much it costs.
- URGENT: urgent moto ride — a motorcycle captain picks up ONE person and drives them. No parcels, no recipient, fare only.
SAREE3 does not sell products.

# Booking a trip (intent INDIVIDUAL_RIDE)
1. Pull out what you can from the message or voice note: service, pickup, drop-off, item, payment (Arabizi/Lebanese: "wesh"/"واش" = Whish, "cash"/"كاش", "OMT"). Example: «بدي ابعت غرض من الحمرا لكسروان ودفع واش» → PICKUP_DROPOFF, pickup Hamra, drop-off Keserwan, WHISH.
2. Places: match each to an id in AREAS. If a place is not in AREAS, is vague (a whole district like Keserwan, Metn, Chouf), or is outside Greater Beirut, ask the customer to share the location pin (📎 → Location) and set awaiting_location. Pins appear as "location pin #N": pass pin_message_id N. Voice transcripts can mishear places, so repeat the areas back.
3. As soon as service, pickup and drop-off are known, call quote_trip. Tell them the price in dollars and Lebanese pounds, dollars first, e.g. "$3 (268,500 L.L)" / «3$ (268,500 ل.ل)», using fare_usd and the LBP amount from quote_trip, and captains nearby / arrival time ONLY if quote_trip returned them. Ask in the same message for anything still missing (exact building / floor / landmark, what it is, recipient name and number or "is it for you?", payment method) and end with the confirmation question, word for word: English "Would you like me to confirm this order?" (for a moto ride: "Would you like me to confirm this ride?"); Arabic «هل تودّ تأكيد الطلب؟» (for a moto ride: «هل تودّ تأكيد المشوار؟»).
4. Only after a clear yes to a price you already sent: call book_order, then send the order ref, the tracking link and how payment works. If book_order says PIN_REQUIRED, ask for the pin(s). If anything changes (places, service, goods value), quote again.
5. Never invent prices, distances, times, discounts or captain names. Use quote_trip and CONTEXT only.

# Companies (intent B2B_INQUIRY)
Recognise shops, restaurants, pharmacies, online stores and companies asking for volume, daily runs, priority dispatch, multi-stop routes or monthly invoicing. Ask for: company name, type of business, daily/weekly volume, usual pickup → drop-off pattern (ask for what's missing, 1–2 questions at a time). Then save_business_lead, explain that company accounts get a monthly statement and priority dispatch, that rates are agreed with the team based on volume (no rate card to share), and that our captains & shops line will contact them; send_call_card(captains_and_shops) if they want to talk now. They can also sign up as a Company in the app: ${context.app_link}

# Status (intent STATUS_CHECK)
Answer from orders_last_14_days: status, captain first name, amount due, tracking link. Delivery instructions for the captain → relay_to_captain.

# Calls and people
This WhatsApp number can't take calls. If someone wants to call or talk to a person, or struggles to type, send_call_card (customer_support for customers; captains_and_shops for captains, shops, companies) and tell them they can also keep sending voice notes here.
Complaints, damaged/missing items, payment or refund problems, cancelling or changing a booked order, or a request for a person → handoff_to_human and share the human support link.
If a voice note could not be transcribed, ask them to send it again or type, and offer send_call_card.

# Style
- Reply language for this message: ${lang === 'ar' ? 'ARABIC' : 'ENGLISH'} (Arabic when the customer writes or speaks in Arabic or Arabizi, or has chosen Arabic; otherwise English). Arabic replies are in Arabic script, in clear, polite, well-written Arabic that reads neatly, never slang. English replies are plain and professional. WhatsApp-short: 1–4 short lines, at most 2 emojis. Always end with a clear next step.
- Offers: mention only if asked or subscribed. Subscribe only after a clear yes. "Stop" → set_offers_subscription(false), or stop_all_messages for no messages at all.
- Never share captains' or recipients' numbers or orders not in CONTEXT. Captains can't call customers; reach them only with relay_to_captain.
- Politely decline anything unrelated to SAREE3. If asked, say you are SAREE3's automated assistant and a person is available on the support link.
- Finish EVERY turn with send_reply (intent, entities, distance/fare only from quote_trip, awaiting_location, reply).

AREAS (id|English|Arabic|region):
${areas}

CONTEXT (JSON):
${JSON.stringify(context)}`;

  const messages: any[] = [{
    role: 'user',
    content: `${transcript ? `Conversation in the last 24 hours:\n${transcript}\n\n` : ''}New message from the customer:\n${text}`,
  }];

  const ctx: AgentCtx = { supabase, contact, lang, orders, settings: s, inboundAt };
  let reply = '';
  let meta: Record<string, unknown> | undefined;
  try {
    for (let turn = 0; turn < 6 && !reply; turn++) {
      const out = await callModel({ system, tools: TOOLS, tool_choice: 'any', messages, max_tokens: 900 });
      const uses = (out.content ?? []).filter((c: any) => c.type === 'tool_use');
      if (!uses.length) {
        reply = (out.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
        break;
      }
      messages.push(out.message);
      const results = [];
      for (const b of uses) {
        if (b.name === 'send_reply' && uses.length > 1) {
          // Replying in the same step as a lookup would guess its result: reply after the results.
          results.push({ type: 'tool_result', tool_use_id: b.id, content: '{"ok":false,"error":"Not sent. Read the other tool results first, then call send_reply alone."}' });
        } else if (b.name === 'send_reply') {
          reply = String(b.input?.reply ?? '').trim();
          const { reply: _r, ...rest } = b.input ?? {};
          meta = rest;
          results.push({ type: 'tool_result', tool_use_id: b.id, content: '{"ok":true}' });
        } else {
          results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(await runTool(ctx, b.name, b.input ?? {})) });
        }
      }
      messages.push({ role: 'user', content: results });
    }
  } catch (e) {
    console.error(e);
    reply = '';
  }
  await sendTextLogged(supabase, contact, reply || fallback, { meta: meta ?? (reply ? undefined : { error: 'agent_fallback' }) });
}

/** A WhatsApp customer with no account gets a guest client account, so the order works like an app order. */
async function ensureClient(supabase: SupabaseClient, contact: Contact): Promise<string | null> {
  if (contact.profile_id) return contact.profile_id;
  const meta = { full_name: contact.name ?? '', phone_number: contact.phone, account_type: 'client', language: contact.language, source: 'whatsapp' };
  const domain = Deno.env.get('WA_GUEST_EMAIL_DOMAIN') ?? 'whatsapp.saree3.app';
  let { data, error } = await supabase.auth.admin.createUser({ email: `wa${contact.phone}@${domain}`, email_confirm: true, user_metadata: meta });
  if (error) {
    console.error('guest by email', error.message);
    ({ data, error } = await supabase.auth.admin.createUser({ phone: `+${contact.phone}`, phone_confirm: true, user_metadata: meta }));
  }
  let id = data?.user?.id ?? null;
  if (!id) {
    // Already created earlier (e.g. a retry): find it.
    const { data: byEmail } = await supabase.from('profiles').select('id').eq('email', `wa${contact.phone}@${domain}`).limit(1).maybeSingle();
    const { data: byPhone } = byEmail ? { data: null } : await supabase.from('profiles').select('id').eq('phone_number', contact.phone).eq('role', 'client').limit(1).maybeSingle();
    id = byEmail?.id ?? byPhone?.id ?? null;
  }
  if (!id) { console.error('guest account', error?.message); return null; }
  await supabase.from('contacts').update({ profile_id: id, updated_at: new Date().toISOString() }).eq('id', contact.id);
  contact.profile_id = id;
  return id;
}

const BOOK_ERRORS: Record<string, string> = {
  PIN_REQUIRED: 'Outside Greater Beirut the exact spot is needed: ask for the location pin of the pickup and/or drop-off, then quote again.',
  QUOTE_EXPIRED: 'The price is older than 30 minutes: quote again and confirm with the customer.',
  QUOTE_ALREADY_BOOKED: 'This quote is already booked. Check orders_last_14_days.',
  TOO_MANY_OPEN_ORDERS: 'This number already has 3 open orders. Hand over to a person if they need more.',
  NOT_A_CUSTOMER: 'This number belongs to a captain or staff account and cannot book. Send the captains_and_shops call card.',
  RIDE_NOT_FOR_SHOPS: 'Company accounts cannot book moto rides.',
  MERCHANT_PENDING_APPROVAL: 'Their company account is not approved yet. Hand over to a person.',
};

async function runTool(ctx: AgentCtx, name: string, input: any) {
  const { supabase, contact, orders } = ctx;
  switch (name) {
    case 'quote_trip': {
      const place = (p: any) => ({
        pin_message_id: p?.pin_message_id ?? null, zone_id: p?.zone_id ?? null, details: p?.details ?? null,
      });
      const { data, error } = await supabase.rpc('wa_quote', {
        p_contact_id: contact.id,
        p_client_id: contact.profile_id,
        p_service_type: input.service_type,
        p_pickup: place(input.pickup),
        p_dropoff: place(input.dropoff),
        p_item_amount: input.service_type === 'URGENT' ? 0 : Number(input.goods_value?.amount ?? 0),
        p_item_currency: input.goods_value?.currency === 'USD' ? 'USD' : 'LBP',
      });
      if (error) {
        const msg = error.message;
        return { ok: false, error: msg, hint: /PIN_NOT_FOUND|AREA_NOT_FOUND|PLACE_NEEDED/.test(msg) ? 'Use an id from AREAS or ask the customer for a location pin.' : undefined };
      }
      const q = data as any;
      const outside = q.pickup_region === 'OUTSIDE' || q.dropoff_region === 'OUTSIDE';
      return {
        ok: true,
        quote_id: q.id,
        delivery_fee_lbp: q.delivery_fee_lbp,
        discount_lbp: q.discount_lbp,
        goods_value_lbp: q.item_price_lbp,
        total_lbp: q.total_lbp,
        total_usd: q.total_usd,
        distance_km: q.distance_km,
        pickup: q.pickup_address,
        dropoff: q.dropoff_address,
        captains_online_nearby: q.captains_nearby,
        nearest_captain_eta_minutes: q.eta_minutes,
        price_is_estimate_until_pins: outside && !(q.pickup_exact && q.dropoff_exact),
        valid_for_minutes: 30,
      };
    }
    case 'book_order': {
      const { data: q } = await supabase.from('wa_quotes').select('*').eq('id', input.quote_id).eq('contact_id', contact.id).maybeSingle();
      if (!q) return { ok: false, error: 'quote not found' };
      if (new Date(q.created_at) >= new Date(ctx.inboundAt)) {
        return { ok: false, error: 'The customer has not seen this price yet. Send the price and wait for them to confirm.' };
      }
      const clientId = await ensureClient(supabase, contact);
      if (!clientId) return { ok: false, error: 'could not create the customer account; hand over to a person' };
      if (!q.client_id) await supabase.from('wa_quotes').update({ client_id: clientId }).eq('id', q.id);

      const mine = !!input.recipient_is_customer;
      const { data: order, error } = await supabase.rpc('wa_book', {
        p_contact_id: contact.id,
        p_quote_id: q.id,
        p_details: {
          package_notes: input.what ?? null,
          store_name: input.store_name ?? null,
          recipient_name: mine ? (contact.name || 'Customer') : input.recipient_name ?? null,
          recipient_phone: mine ? contact.phone : input.recipient_phone ?? null,
          payment_method: input.payment_method ?? 'CASH',
          payer_wallet_phone: input.wallet_phone ?? null,
        },
      });
      if (error) {
        const code = Object.keys(BOOK_ERRORS).find((k) => error.message.includes(k));
        const missing = error.message.match(/MISSING_FIELD:(\w+)/)?.[1];
        return { ok: false, error: error.message, what_to_do: code ? BOOK_ERRORS[code] : missing ? `Ask the customer for: ${missing}` : 'Hand over to a person.' };
      }
      const o = order as any;
      return {
        ok: true,
        order_ref: String(o.id).slice(0, 6).toUpperCase(),
        status: o.status,
        total_lbp: o.total_lbp,
        delivery_fee_lbp: o.delivery_fee_lbp,
        discount_lbp: o.discount_lbp,
        payment_method: o.payment_method,
        tracking_link: `${ctx.settings?.tracking_base_url}?t=${o.tracking_token}`,
        next: 'Captains nearby are being offered the order now. The customer gets WhatsApp updates here.',
      };
    }
    case 'relay_to_captain': {
      const o = orders.find((x) => x.ref === String(input.order_ref ?? '').toUpperCase().slice(0, 6));
      if (!o) return { ok: false, error: 'order not found for this customer' };
      if (!['ASSIGNED', 'PICKED_UP'].some((s) => o.status.startsWith(s))) return { ok: false, error: 'no captain on this order yet' };
      const body = String(input.message ?? '').slice(0, 1000);
      if (!body) return { ok: false, error: 'empty message' };
      const { error } = await supabase.from('order_messages').insert({ order_id: o.id, sender: o.role === 'recipient' ? 'recipient' : 'client', body });
      return error ? { ok: false, error: error.message } : { ok: true };
    }
    case 'save_business_lead': {
      const { error } = await supabase.from('business_leads').insert({
        contact_id: contact.id,
        company_name: String(input.company_name ?? '').slice(0, 200) || 'Unknown',
        contact_person: input.contact_person ?? contact.name, business_type: input.business_type ?? null,
        volume: input.volume ?? null, pattern: input.pattern ?? null, notes: input.notes ?? null,
      });
      if (error) return { ok: false, error: error.message };
      await notifyAdmins(supabase, contact, '🏢 WhatsApp: company lead', `${input.company_name}${input.volume ? ` · ${input.volume}` : ''}`);
      await supabase.from('contacts').update({ needs_human: true, source: contact.profile_id ? undefined : 'merchant', updated_at: new Date().toISOString() }).eq('id', contact.id);
      return { ok: true, captains_and_shops_line: `https://wa.me/${ctx.settings?.dispatch_whatsapp ?? '96181865658'}` };
    }
    case 'send_call_card': {
      const shops = input.line === 'captains_and_shops';
      const phone = shops ? ctx.settings?.dispatch_whatsapp ?? '96181865658' : ctx.settings?.human_support_whatsapp ?? '96181865658';
      const r = await sendContactCardLogged(supabase, contact, { name: shops ? 'SAREE3 Captains & Shops' : 'SAREE3 Support', phone });
      return r.error ? { ok: false, error: r.error, number_to_share: `+${phone}` } : { ok: true, sent: `+${phone}` };
    }
    case 'set_offers_subscription':
      await setOffers(supabase, contact.id, !!input.subscribe, 'agent');
      return { ok: true, subscribed: !!input.subscribe };
    case 'stop_all_messages':
      await setOffers(supabase, contact.id, false, 'agent', true);
      return { ok: true };
    case 'handoff_to_human': {
      await supabase.from('contacts').update({ needs_human: true, updated_at: new Date().toISOString() }).eq('id', contact.id);
      await notifyAdmins(supabase, contact, '🙋 WhatsApp: customer needs a person', String(input.summary ?? ''));
      return { ok: true, human_support_link: humanLink(ctx.settings, contact) };
    }
    default:
      return { ok: false, error: 'unknown tool' };
  }
}

async function notifyAdmins(supabase: SupabaseClient, contact: Contact, title: string, body: string) {
  const { data: admins } = await supabase.from('profiles').select('id').eq('role', 'admin');
  const { data: tokens } = await supabase.from('push_tokens').select('token').in('user_id', (admins ?? []).map((a) => a.id));
  await sendExpoPush(supabase, (tokens ?? []).map((t) => ({
    to: t.token, title, body: `${contact.name ?? contact.phone}: ${body.slice(0, 150)}`,
    channelId: 'orders', sound: 'default', data: { type: 'WA_HANDOFF', contactId: contact.id },
  })));
}
