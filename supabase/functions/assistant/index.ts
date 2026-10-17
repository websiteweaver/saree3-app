// assistant — "talk to SAREE3" inside the app.
//
// The customer holds the mic and speaks (or types). This function:
//   1. turns the voice note into text (OpenAI, same key as the WhatsApp agent),
//   2. understands it with Claude, using only that customer's own data,
//   3. answers in their language and returns an ACTION the app performs —
//      normally opening the order screen already filled in. It never creates an
//      order by itself: the customer still sees the price and taps Confirm.
//
// Called from the app with the signed-in user's token.
// Secrets: ANTHROPIC_API_KEY (optional ANTHROPIC_MODEL), OPENAI_API_KEY for voice.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { publicKey } from '../_shared/keys.ts';
import { adminClient } from '../_shared/expo-push.ts';
import { transcribeAudio } from '../_shared/transcribe.ts';
import { speakToUrl } from '../_shared/tts.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Place = { lat: number; lng: number; address: string };
type Action =
  | { type: 'NEW_ORDER'; service_type: string; pickup: Place; dropoff: Place; notes?: string; store_name?: string; goods_amount?: number; goods_currency?: string; recipient_name?: string; recipient_phone?: string }
  | { type: 'OPEN'; screen: 'orders' | 'home' | 'settings' | 'support' | 'search'; order_id?: string; query?: string };

const MAX_AUDIO = 8 * 1024 * 1024; // ~10 minutes of speech

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, publicKey(), {
    auth: { persistSession: false },
    global: { headers: { Authorization: auth } },
  });
  const { data: who } = await userClient.auth.getUser();
  const user = who?.user;
  if (!user) return reply({ error: 'unauthorized' }, 401);

  let text = '';
  let transcript: string | null = null;
  let lang = 'ar';
  let here: { lat: number; lng: number } | null = null;
  let speak = false;

  try {
    const type = req.headers.get('content-type') ?? '';
    if (type.includes('multipart/form-data')) {
      const form = await req.formData();
      lang = String(form.get('language') ?? 'ar');
      speak = String(form.get('speak') ?? '') === '1';
      const lat = Number(form.get('lat')), lng = Number(form.get('lng'));
      if (Number.isFinite(lat) && Number.isFinite(lng)) here = { lat, lng };
      text = String(form.get('text') ?? '');
      const file = form.get('audio');
      if (file instanceof File) {
        if (file.size > MAX_AUDIO) return reply({ error: 'AUDIO_TOO_LONG' }, 413);
        const t = await transcribeAudio(await file.arrayBuffer(), file.type || 'audio/m4a', file.name || 'voice.m4a');
        if (!t.text) {
          console.error(`assistant: transcription failed (${file.size} bytes, ${file.type || 'no type'}): ${t.error}`);
          return reply({ error: 'TRANSCRIPTION_FAILED', detail: t.error }, 200);
        }
        transcript = t.text;
        text = t.text;
      }
    } else {
      const body = await req.json();
      text = String(body?.text ?? '');
      lang = String(body?.language ?? 'ar');
      speak = body?.speak === true;
      if (Number.isFinite(body?.lat) && Number.isFinite(body?.lng)) here = { lat: Number(body.lat), lng: Number(body.lng) };
    }
  } catch (e) {
    return reply({ error: 'bad request', detail: String(e) }, 400);
  }
  text = text.trim().slice(0, 1500);
  if (!text) return reply({ error: 'EMPTY' }, 200);

  const admin = adminClient();
  const language = lang === 'en' ? 'en' : 'ar';
  const out = await think(admin, user.id, text, language, here);
  const audio_url = speak && out.reply ? await speakToUrl(admin, user.id, out.reply, language) : null;
  return reply({ transcript, ...out, audio_url });
});

async function think(supabase: SupabaseClient, userId: string, text: string, lang: 'ar' | 'en', here: { lat: number; lng: number } | null) {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) return { reply: lang === 'ar' ? 'المساعد الصوتي مش شغال هلق.' : 'The assistant is not available right now.', action: null };

  const [{ data: s }, { data: profile }, { data: orders }, { data: zones }] = await Promise.all([
    supabase.from('app_settings').select('*').eq('id', 1).single(),
    supabase.from('profiles').select('full_name, role, language').eq('id', userId).single(),
    supabase.from('orders').select('id, status, service_type, pickup_address, dropoff_address, total_lbp, created_at, tracking_token')
      .or(`client_id.eq.${userId},merchant_id.eq.${userId}`).order('created_at', { ascending: false }).limit(5),
    supabase.from('zones').select('id, name_en, name_ar, region').eq('is_active', true),
  ]);

  const areas = (zones ?? []).map((z) => `${z.id}|${z.name_en}|${z.name_ar}|${z.region}`).join('\n');
  const context = {
    customer: { first_name: (profile?.full_name ?? '').split(' ')[0] || null, account: profile?.role ?? 'client' },
    location_available: !!here,
    recent_orders: (orders ?? []).map((o) => ({
      ref: o.id.slice(0, 6).toUpperCase(), status: o.status, service_type: o.service_type,
      from: o.pickup_address, to: o.dropoff_address, total_lbp: o.total_lbp, created_at: o.created_at,
      active: ['PENDING', 'ASSIGNED', 'PICKED_UP'].includes(o.status),
    })),
    price_guide_lbp: {
      inside_beirut: s?.beirut_flat_lbp ?? 300000,
      greater_beirut: s?.greater_beirut_flat_lbp ?? 450000,
      outside_greater_beirut: 'by distance — use quote_price',
      urgent_moto_ride: 'same fare as a delivery',
      usd_rate_lbp: s?.usd_rate_lbp ?? 89500,
    },
    payments: ['cash to the captain', 'Whish Money', 'OMT Pay'],
    support_whatsapp: `https://wa.me/${s?.human_support_whatsapp ?? '96181865658'}`,
  };

  const system = `You are the SAREE3 (سريع) assistant inside the SAREE3 app, a Lebanese courier service. The customer is talking to you, often by voice, so keep answers very short and easy to hear: 1–3 sentences, no lists, no markdown, at most one emoji.

Services: PICKUP_DROPOFF (collect something from A and deliver it to B), STORE_ORDER (buy from a shop and bring it), URGENT (urgent moto ride: a motorcycle captain picks the customer up and drives them; no parcels).

What you do:
- Booking: work out the service, the pickup and the drop-off, then call open_order_form. That opens the order screen already filled in; the customer sees the price there and taps Confirm. You never book by yourself, and you never promise that an order was placed.
- Places: match what they say to an id in AREAS, or use {"use_my_location": true} for "from here / من هون" when location_available is true. If you cannot tell which place they mean, ask one short question.
- Price questions: call quote_price and answer with the number it returns. Never invent a price, a distance or an arrival time.
- Their orders: answer from recent_orders (status, where to, amount). To show one, call open_screen with the order ref.
- Anything else about SAREE3: answer briefly. Complaints, refunds, cancelling or changing an order, or anything you are unsure about: say a person will help and call open_screen with screen "support".
- Not about SAREE3: say politely that you only help with SAREE3 deliveries and rides.

Language: reply in ${lang === 'ar' ? 'ARABIC (Arabic script, clear, polite, neat — no slang)' : 'ENGLISH (plain and professional)'}. Voice transcripts mishear place names, so if a place sounds unlikely, repeat it back in your answer.

AREAS (id|English|Arabic|region):
${areas}

CONTEXT (JSON):
${JSON.stringify(context)}`;

  const PLACE = {
    type: 'object',
    properties: {
      zone_id: { type: 'string', description: 'An id from AREAS' },
      use_my_location: { type: 'boolean', description: "The customer's current location (only if location_available)" },
      details: { type: 'string', description: 'Building, street, floor or landmark they mentioned' },
    },
  };
  const tools = [
    {
      name: 'quote_price',
      description: 'The real price for a trip, the same one the app charges. Use it for every price question.',
      input_schema: {
        type: 'object',
        properties: {
          service_type: { type: 'string', enum: ['PICKUP_DROPOFF', 'STORE_ORDER', 'URGENT'] },
          pickup: PLACE, dropoff: PLACE,
          goods_value: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string', enum: ['LBP', 'USD'] } } },
        },
        required: ['service_type', 'pickup', 'dropoff'],
      },
    },
    {
      name: 'open_order_form',
      description: 'Open the order screen filled in with what the customer asked for, so they can check the price and confirm. Use as soon as you know the service, the pickup and the drop-off.',
      input_schema: {
        type: 'object',
        properties: {
          service_type: { type: 'string', enum: ['PICKUP_DROPOFF', 'STORE_ORDER', 'URGENT'] },
          pickup: PLACE, dropoff: PLACE,
          what: { type: 'string', description: 'What to pick up or buy' },
          store_name: { type: 'string' },
          goods_value: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string', enum: ['LBP', 'USD'] } } },
          recipient_name: { type: 'string' },
          recipient_phone: { type: 'string' },
        },
        required: ['service_type', 'pickup', 'dropoff'],
      },
    },
    {
      name: 'open_screen',
      description: 'Take the customer to a screen: their orders, one order, the home map, settings, WhatsApp support, or a search.',
      input_schema: {
        type: 'object',
        properties: {
          screen: { type: 'string', enum: ['orders', 'order', 'home', 'settings', 'support', 'search'] },
          order_ref: { type: 'string', description: '6-character ref from recent_orders, for screen "order"' },
          query: { type: 'string', description: 'What to search, for screen "search"' },
        },
        required: ['screen'],
      },
    },
  ];

  const messages: any[] = [{ role: 'user', content: text }];
  let action: Action | null = null;
  let answer = '';
  try {
    for (let turn = 0; turn < 4; turn++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-haiku-4-5-20251001', max_tokens: 600, system, tools, messages }),
      });
      if (!res.ok) throw new Error(`anthropic ${res.status}: ${await res.text()}`);
      const out = await res.json();
      const texts = (out.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join(' ').trim();
      if (out.stop_reason !== 'tool_use') { answer = texts || answer; break; }
      answer = texts || answer;
      messages.push({ role: 'assistant', content: out.content });
      const results = [];
      for (const b of (out.content ?? []).filter((c: any) => c.type === 'tool_use')) {
        const r = await runTool(supabase, userId, here, b.name, b.input ?? {});
        if (r.action) action = r.action;
        results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(r.result) });
      }
      messages.push({ role: 'user', content: results });
    }
  } catch (e) {
    console.error(e);
    return {
      reply: lang === 'ar' ? 'صار في مشكلة صغيرة. جرّب مرة تانية أو احكي مع فريقنا.' : 'Something went wrong. Please try again or chat with our team.',
      action: { type: 'OPEN', screen: 'support' } as Action,
    };
  }
  return { reply: answer, action };
}

function resolvePlace(
  input: any,
  here: { lat: number; lng: number } | null,
  zones: Array<{ id: string; name_en: string; name_ar: string }>,
): Place | { error: string } {
  const details = String(input?.details ?? '').trim();
  if (input?.use_my_location) {
    if (!here) return { error: 'NO_LOCATION: ask the customer which area, or to set the pin on the map' };
    return { lat: here.lat, lng: here.lng, address: details || 'My location' };
  }
  const z = zones.find((x) => x.id === String(input?.zone_id ?? ''));
  if (!z) return { error: 'PLACE_NEEDED: use a zone_id from AREAS, or use_my_location' };
  const zone = z as any;
  return {
    lat: Number(zone.center_lat ?? 0),
    lng: Number(zone.center_lng ?? 0),
    address: `${details ? `${details} · ` : ''}${z.name_en} / ${z.name_ar}`,
  };
}

async function runTool(
  supabase: SupabaseClient,
  userId: string,
  here: { lat: number; lng: number } | null,
  name: string,
  input: any,
): Promise<{ result: unknown; action?: Action }> {
  // Zone centres are needed to turn an area into coordinates.
  const withCentres = async () => {
    const { data } = await supabase.from('zones').select('id, name_en, name_ar, center_lat, center_lng').eq('is_active', true);
    return (data ?? []) as any[];
  };

  switch (name) {
    case 'quote_price':
    case 'open_order_form': {
      const all = await withCentres();
      const pickup = resolvePlace(input.pickup, here, all);
      const dropoff = resolvePlace(input.dropoff, here, all);
      if ('error' in pickup) return { result: { ok: false, error: `pickup ${pickup.error}` } };
      if ('error' in dropoff) return { result: { ok: false, error: `dropoff ${dropoff.error}` } };
      const service = ['PICKUP_DROPOFF', 'STORE_ORDER', 'URGENT'].includes(input.service_type) ? input.service_type : 'PICKUP_DROPOFF';
      const amount = service === 'URGENT' ? 0 : Math.max(0, Number(input.goods_value?.amount ?? 0)) || 0;
      const currency = input.goods_value?.currency === 'USD' ? 'USD' : 'LBP';

      const { data: q, error } = await supabase.rpc('quote_order', {
        p_service_type: service,
        p_pickup_lat: pickup.lat, p_pickup_lng: pickup.lng,
        p_dropoff_lat: dropoff.lat, p_dropoff_lng: dropoff.lng,
        p_item_amount: amount, p_item_currency: currency, p_promo_code: null, p_client_id: userId,
      }).single();
      if (error) return { result: { ok: false, error: error.message } };
      const quote = q as any;
      const result = {
        ok: true,
        delivery_fee_lbp: quote.delivery_fee_lbp,
        discount_lbp: quote.discount_lbp,
        total_lbp: quote.total_lbp,
        total_usd: quote.total_usd,
        distance_km: quote.distance_km,
        pickup: pickup.address,
        dropoff: dropoff.address,
        note: name === 'open_order_form' ? 'The order screen is open with these details. The customer still has to tap Confirm.' : undefined,
      };
      if (name === 'quote_price') return { result };
      return {
        result,
        action: {
          type: 'NEW_ORDER',
          service_type: service,
          pickup, dropoff,
          notes: String(input.what ?? '').slice(0, 300) || undefined,
          store_name: String(input.store_name ?? '').slice(0, 120) || undefined,
          goods_amount: amount || undefined,
          goods_currency: amount ? currency : undefined,
          recipient_name: String(input.recipient_name ?? '').slice(0, 80) || undefined,
          recipient_phone: String(input.recipient_phone ?? '').replace(/[^\d+]/g, '').slice(0, 20) || undefined,
        },
      };
    }
    case 'open_screen': {
      const screen = ['orders', 'order', 'home', 'settings', 'support', 'search'].includes(input.screen) ? input.screen : 'home';
      if (screen === 'order') {
        const ref = String(input.order_ref ?? '').toUpperCase().slice(0, 6);
        const { data } = await supabase.from('orders').select('id').or(`client_id.eq.${userId},merchant_id.eq.${userId}`)
          .order('created_at', { ascending: false }).limit(20);
        const found = (data ?? []).find((o) => o.id.slice(0, 6).toUpperCase() === ref);
        if (!found) return { result: { ok: false, error: 'order not found for this customer' } };
        return { result: { ok: true }, action: { type: 'OPEN', screen: 'orders', order_id: found.id } };
      }
      return {
        result: { ok: true },
        action: { type: 'OPEN', screen: screen as 'orders' | 'home' | 'settings' | 'support' | 'search', query: input.query ? String(input.query).slice(0, 80) : undefined },
      };
    }
    default:
      return { result: { ok: false, error: 'unknown tool' } };
  }
}
