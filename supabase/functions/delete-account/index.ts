// delete-account — permanently deletes the signed-in user's SAREE3 account.
// Called from Settings → Delete account (user JWT required).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { publicKey } from '../_shared/keys.ts';
import { adminClient } from '../_shared/expo-push.ts';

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
  const { data: userData } = await userClient.auth.getUser();
  const user = userData.user;
  if (!user) return reply({ error: 'NOT_SIGNED_IN' }, 401);

  const { data: blocker } = await userClient.rpc('account_deletion_blocker');
  if (blocker) return reply({ error: blocker }, 409);

  const admin = adminClient();

  // Remove uploaded payment receipts (stored under receipts/<user id>/).
  const { data: files } = await admin.storage.from('receipts').list(user.id, { limit: 1000 });
  if (files?.length) {
    await admin.storage.from('receipts').remove(files.map((f) => `${user.id}/${f.name}`));
  }

  // Deleting the auth user cascades to profiles → drivers, push_tokens, offers, wallet rows.
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return reply({ error: error.message }, 500);

  return reply({ deleted: true });
});
