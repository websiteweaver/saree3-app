// WhatsApp Cloud API (Meta Graph API) helpers.
//
// Secrets (supabase secrets set …):
//   WA_TOKEN            permanent System User access token (whatsapp_business_messaging)
//   WA_PHONE_NUMBER_ID  the Phone number ID of 76358880 (the AI number) in WhatsApp Manager / App Dashboard
//   WA_APP_SECRET       Meta app secret, to verify webhook signatures
//   WA_VERIFY_TOKEN     any long random string you also type in the webhook settings
//   WA_GRAPH_VERSION    optional, defaults to v25.0
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { renderTemplate, TEMPLATES, type TemplateName } from './wa-templates.ts';
import { dollars, sendExpoPush } from './expo-push.ts';

export type Lang = 'ar' | 'en';
export type WaResult = { id?: string; error?: string };

const graph = () => `https://graph.facebook.com/${Deno.env.get('WA_GRAPH_VERSION') ?? 'v25.0'}`;

/** Digits only, international format: "+961 81 223 452", "0081223452", "081223452" and "81223452" all become 96181223452. */
export function waNumber(raw: unknown): string {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('9610')) d = '961' + d.slice(4);
  if (!d.startsWith('961')) {
    if (d.startsWith('0')) d = d.slice(1);
    if (d.length >= 7 && d.length <= 8) d = '961' + d;
  }
  return d;
}

async function post(payload: Record<string, unknown>, bare = false): Promise<WaResult> {
  if (typeof payload.to === 'string') payload = { ...payload, to: waNumber(payload.to) };
  const token = Deno.env.get('WA_TOKEN');
  const phoneId = Deno.env.get('WA_PHONE_NUMBER_ID');
  if (!token || !phoneId) {
    console.error('whatsapp send: WA_TOKEN or WA_PHONE_NUMBER_ID is missing');
    return { error: 'WhatsApp is not configured (WA_TOKEN / WA_PHONE_NUMBER_ID)' };
  }
  try {
    const res = await fetch(`${graph()}/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(bare ? { messaging_product: 'whatsapp', ...payload } : { messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = body?.error?.error_data?.details ?? body?.error?.message ?? `HTTP ${res.status}`;
      // Shows in Supabase → Edge Functions → Logs, so a failed reply is never silent.
      console.error(`whatsapp send failed (HTTP ${res.status}, code ${body?.error?.code ?? '-'}): ${error}`);
      return { error };
    }
    return { id: body?.messages?.[0]?.id };
  } catch (e) {
    console.error('whatsapp send failed:', String(e));
    return { error: String(e) };
  }
}

/** Template variables may not contain new lines, tabs or 4+ spaces. */
export const cleanParam = (s: unknown, max = 900) =>
  String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, max) || '-';

export function sendTemplate(to: string, name: TemplateName, lang: Lang, params: string[]) {
  return post({
    to,
    type: 'template',
    template: {
      name,
      language: { code: lang },
      components: params.length ? [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: cleanParam(p) })) }] : [],
    },
  });
}

/** Free-form text: only inside the 24-hour window after the person's last message. */
export const sendText = (to: string, body: string) =>
  post({ to, type: 'text', text: { body: body.slice(0, 4000), preview_url: true } });

/** Up to 3 reply buttons (titles ≤ 20 chars). 24-hour window only. */
export const sendButtons = (to: string, body: string, buttons: Array<{ id: string; title: string }>) =>
  post({
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  });

export const markRead = (messageId: string) => post({ status: 'read', message_id: messageId }, true);

export const windowOpen = (lastInboundAt: string | null | undefined) =>
  !!lastInboundAt && Date.now() - new Date(lastInboundAt).getTime() < 23.5 * 3600 * 1000;

/** Sends a template and records it (with the rendered text) in wa_messages. */
export async function sendTemplateLogged(
  supabase: SupabaseClient,
  contact: { id: number; phone: string },
  name: TemplateName,
  lang: Lang,
  params: string[],
  extra: { order_id?: string; broadcast_id?: number; author?: string } = {},
) {
  const r = await sendTemplate(contact.phone, name, lang, params);
  // Meta charges marketing templates always, and utility templates outside the 24-hour window.
  let billable = TEMPLATES[name].category === 'MARKETING';
  if (!billable) {
    const { data: c } = await supabase.from('contacts').select('last_inbound_at').eq('id', contact.id).maybeSingle();
    billable = !windowOpen(c?.last_inbound_at);
  }
  await supabase.from('wa_messages').insert({
    billable: !!r.id && billable,
    contact_id: contact.id,
    direction: 'out',
    author: extra.author ?? 'system',
    kind: 'template',
    category: TEMPLATES[name].category.toLowerCase(),
    template: name,
    body: renderTemplate(name, lang, params.map((p) => cleanParam(p))),
    order_id: extra.order_id ?? null,
    broadcast_id: extra.broadcast_id ?? null,
    wa_message_id: r.id ?? null,
    status: r.id ? 'sent' : 'failed',
    error: r.error ?? null,
  });
  return r;
}

export async function sendTextLogged(
  supabase: SupabaseClient,
  contact: { id: number; phone: string },
  body: string,
  extra: { order_id?: string; author?: string; meta?: Record<string, unknown> } = {},
) {
  const r = await sendText(contact.phone, body);
  await supabase.from('wa_messages').insert({
    contact_id: contact.id,
    direction: 'out',
    author: extra.author ?? 'agent',
    kind: 'text',
    category: 'service',
    body,
    order_id: extra.order_id ?? null,
    meta: extra.meta ?? null,
    wa_message_id: r.id ?? null,
    status: r.id ? 'sent' : 'failed',
    error: r.error ?? null,
  });
  return r;
}

/**
 * A copy for the owner (app_settings.team_copy_whatsapp, e.g. 96170606980) of a chat message or a
 * new order. Free text while her 24-hour window is open (she wrote to 76 in the last day), otherwise
 * the saree3_team_copy template. Not logged in wa_messages, so it never mixes into her own test chats.
 */
export async function copyToTeam(supabase: SupabaseClient, title: string, details: string, media?: { mediaId: string }) {
  const { data: s } = await supabase.from('app_settings').select('team_copy_whatsapp').eq('id', 1).maybeSingle();
  const to = String(s?.team_copy_whatsapp ?? '').replace(/\D/g, '');
  if (to.length < 8) return { skipped: 'no team number' };
  const { data: c } = await supabase.from('contacts').select('last_inbound_at').eq('phone', to).maybeSingle();
  const open = windowOpen(c?.last_inbound_at);
  // A photo, video or voice note: the file itself too (free messages only, templates can't carry it).
  if (open && media?.mediaId) {
    const m = await forwardMedia(to, media.mediaId, `${title}\n${details}`.slice(0, 1000));
    if (!m.error) return m;
    console.error(`team copy media to ${to} failed: ${m.error}`);
  }
  const r = open
    ? await sendText(to, `${title}\n${details}`.slice(0, 4000))
    : await sendTemplate(to, 'saree3_team_copy', 'ar', [title, details]);
  if (r.error) console.error(`team copy to ${to} failed: ${r.error}`);
  return r;
}

/**
 * Sends someone a file another person sent to 76: download it from Meta, upload it again on our
 * number (a received media id can't be sent on), then send it (with a caption for photos and videos).
 */
export async function forwardMedia(to: string, mediaId: string, caption: string): Promise<WaResult> {
  const media = await downloadMedia(mediaId);
  if (!media.bytes) return { error: media.error ?? 'download failed' };
  const token = Deno.env.get('WA_TOKEN');
  const phoneId = Deno.env.get('WA_PHONE_NUMBER_ID');
  if (!token || !phoneId) return { error: 'WhatsApp is not configured' };
  const mime = (media.mime ?? 'image/jpeg').split(';')[0].trim();
  const kind = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'document';
  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mime);
    form.append('file', new Blob([media.bytes], { type: mime }), `file.${mime.split('/')[1] ?? 'bin'}`);
    const up = await fetch(`${graph()}/${phoneId}/media`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form, signal: AbortSignal.timeout(30_000),
    });
    const u = await up.json().catch(() => ({}));
    if (!up.ok || !u?.id) return { error: u?.error?.message ?? `upload HTTP ${up.status}` };
    const body: Record<string, unknown> = { id: u.id };
    if (kind === 'image' || kind === 'video' || kind === 'document') body.caption = caption.slice(0, 1000);
    const sent = await post({ to, type: kind, [kind]: body });
    // Audio can't carry a caption: send the text after it.
    if (!sent.error && kind === 'audio') await sendText(to, caption);
    return sent;
  } catch (e) {
    return { error: String(e) };
  }
}

/** True when this WhatsApp number is the owner's copy number (her own messages aren't copied back). */
export async function isTeamCopyNumber(supabase: SupabaseClient, phone: string) {
  const { data: s } = await supabase.from('app_settings').select('team_copy_whatsapp').eq('id', 1).maybeSingle();
  const to = String(s?.team_copy_whatsapp ?? '').replace(/\D/g, '');
  return !!to && to.slice(-8) === phone.replace(/\D/g, '').slice(-8);
}

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret). */
export async function validSignature(raw: string, header: string | null) {
  const secret = Deno.env.get('WA_APP_SECRET');
  if (!secret || !header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  const given = header.slice(7);
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export const lbp = (n: number, lang: Lang) => `${dollars(n)} · ${Math.round(n).toLocaleString('en-US')} ${lang === 'ar' ? 'ل.ل' : 'L.L'}`;
export const firstName = (s: string | null | undefined) => (s ?? '').trim().split(/\s+/)[0] || '';

/** Downloads a media file (voice note, image) a person sent: id → short-lived URL → bytes. */
export async function downloadMedia(mediaId: string): Promise<{ bytes?: ArrayBuffer; mime?: string; error?: string }> {
  const token = Deno.env.get('WA_TOKEN');
  if (!token) return { error: 'WhatsApp is not configured (WA_TOKEN)' };
  try {
    const meta = await fetch(`${graph()}/${mediaId}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    const info = await meta.json().catch(() => ({}));
    if (!meta.ok || !info?.url) return { error: info?.error?.message ?? `media HTTP ${meta.status}` };
    const file = await fetch(info.url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    if (!file.ok) return { error: `media download HTTP ${file.status}` };
    return { bytes: await file.arrayBuffer(), mime: String(info.mime_type ?? 'audio/ogg') };
  } catch (e) {
    return { error: String(e) };
  }
}

/** A contact card the person can tap to call or chat (e.g. customer support 70358880). */
export async function sendContactCardLogged(
  supabase: SupabaseClient,
  contact: { id: number; phone: string },
  card: { name: string; phone: string },
) {
  const r = await post({
    to: contact.phone,
    type: 'contacts',
    contacts: [{
      name: { formatted_name: card.name, first_name: card.name },
      org: { company: 'SAREE3 سريع' },
      phones: [{ phone: `+${card.phone}`, type: 'WORK', wa_id: card.phone }],
    }],
  });
  await supabase.from('wa_messages').insert({
    contact_id: contact.id, direction: 'out', author: 'agent', kind: 'contact', category: 'service',
    body: `📇 ${card.name} +${card.phone}`, wa_message_id: r.id ?? null, status: r.id ? 'sent' : 'failed', error: r.error ?? null,
  });
  return r;
}

/** Accounts (with the app installed on a phone) that belong to this WhatsApp number. */
export async function appUsersForPhone(supabase: SupabaseClient, phone: string | null | undefined): Promise<string[]> {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 8) return [];
  const { data: profiles } = await supabase.from('profiles').select('id').eq('phone_number', `+${digits}`);
  const ids = (profiles ?? []).map((p: { id: string }) => p.id);
  if (!ids.length) return [];
  const { data: tokens } = await supabase.from('push_tokens').select('user_id').in('user_id', ids);
  return [...new Set((tokens ?? []).map((t: { user_id: string }) => t.user_id))];
}

/**
 * Free first: someone who has the SAREE3 app gets an app notification; only people without it
 * (no account yet, or an iPhone before the iOS app) get the WhatsApp message, which Meta may charge.
 */
export async function appFirst(
  supabase: SupabaseClient,
  phone: string | null | undefined,
  push: { title: string; body: string; data?: Record<string, unknown> },
  whatsapp: () => Promise<{ id?: string; error?: string }>,
): Promise<{ id?: string; error?: string; via: 'app' | 'whatsapp' }> {
  const users = await appUsersForPhone(supabase, phone);
  if (users.length) {
    const { data: tokens } = await supabase.from('push_tokens').select('token').in('user_id', users);
    const to = (tokens ?? []).map((t: { token: string }) => t.token);
    if (to.length) {
      await sendExpoPush(supabase, to.map((t) => ({ to: t, title: push.title, body: push.body, data: push.data, channelId: 'orders' })));
      return { id: 'push', via: 'app' };
    }
  }
  return { ...(await whatsapp()), via: 'whatsapp' };
}
