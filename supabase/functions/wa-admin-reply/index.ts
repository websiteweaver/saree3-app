// wa-admin-reply — a SAREE3 team member answers a WhatsApp chat from the admin inbox.
// Free text is only allowed within 24 hours of the person's last message (WhatsApp rule).
// Sending pauses the AI agent for that chat for 12 hours so the two don't talk over each other.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { publicKey } from '../_shared/keys.ts';
import { adminClient } from '../_shared/expo-push.ts';
import { sendTextLogged, windowOpen } from '../_shared/whatsapp.ts';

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

  const { contact_id, body } = await req.json();
  const text = String(body ?? '').trim();
  if (!text) return reply({ error: 'empty' }, 400);

  const supabase = adminClient();
  const { data: contact } = await supabase.from('contacts').select('id, phone, last_inbound_at').eq('id', contact_id).single();
  if (!contact) return reply({ error: 'contact not found' }, 404);
  if (!windowOpen(contact.last_inbound_at)) return reply({ error: 'WINDOW_CLOSED' }, 409);

  const r = await sendTextLogged(supabase, contact, text, { author: 'admin' });
  await supabase
    .from('contacts')
    .update({ bot_paused_until: new Date(Date.now() + 12 * 3600 * 1000).toISOString(), needs_human: false, updated_at: new Date().toISOString() })
    .eq('id', contact.id);
  return reply(r.error ? { error: r.error } : { ok: true });
});
