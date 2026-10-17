-- SAREE3 · works with both Supabase key systems.
-- New projects only have publishable/secret keys (sb_publishable_… / sb_secret_…). Secret keys are
-- not JWTs, so they travel in the `apikey` header; legacy service_role JWTs also go in Authorization.
--
-- One-time setup (SQL Editor), use EITHER name for the key:
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1', 'functions_url');
--   select vault.create_secret('<sb_secret_… key>', 'secret_key');

create or replace function public.call_edge_function(p_name text, p_body jsonb)
returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare
  v_url text;
  v_key text;
  v_headers jsonb;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'functions_url';
  select coalesce(
           (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key' limit 1),
           (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key' limit 1)
         ) into v_key;
  if v_url is null or v_key is null then
    raise warning 'SAREE3: vault secrets functions_url / secret_key missing — skipping %', p_name;
    return;
  end if;

  v_headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key);
  if v_key like 'eyJ%' then
    v_headers := v_headers || jsonb_build_object('Authorization', 'Bearer ' || v_key);
  end if;

  perform net.http_post(
    url     := rtrim(v_url, '/') || '/' || p_name,
    headers := v_headers,
    body    := p_body
  );
end;
$$;
revoke all on function public.call_edge_function(text, jsonb) from public, anon, authenticated;
