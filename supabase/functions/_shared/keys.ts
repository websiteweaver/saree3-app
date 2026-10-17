// Supabase API keys, for both key systems:
//   • new projects: publishable (sb_publishable_…) + secret (sb_secret_…) keys,
//     exposed to Edge Functions as SUPABASE_PUBLISHABLE_KEYS / SUPABASE_SECRET_KEYS (JSON by name)
//   • older projects: legacy anon / service_role JWTs (SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY)

function keysFromJson(name: string): string[] {
  try {
    const raw = Deno.env.get(name);
    if (!raw) return [];
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const ordered = obj.default ? [obj.default, ...Object.values(obj)] : Object.values(obj);
    return [...new Set(ordered.filter((v): v is string => typeof v === 'string' && v.length > 0))];
  } catch {
    return [];
  }
}

/** Key with full access, for server-side clients. */
export const serviceKey = () => keysFromJson('SUPABASE_SECRET_KEYS')[0] ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

/** Public key, for clients acting as the signed-in user. */
export const publicKey = () => keysFromJson('SUPABASE_PUBLISHABLE_KEYS')[0] ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '';

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True when the request comes from the database (pg_net) or another function holding a secret key. */
export function isServiceCall(req: Request) {
  const valid = keysFromJson('SUPABASE_SECRET_KEYS');
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) valid.push(legacy);
  const given = [req.headers.get('apikey') ?? '', (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')].filter(Boolean);
  return given.some((g) => valid.some((v) => same(g, v)));
}
