-- ============================================================================
-- SAREE3 · automatic dispatch + status push notifications
--
-- 1. New order        → dispatch-order edge function pings nearby drivers
--                        (same area first — a Hamra driver gets Hamra orders).
-- 2. Nobody accepts   → pg_cron re-runs dispatch every minute with a wider radius.
-- 3. Status changes   → notify-status edge function pushes the client.
--
-- One-time setup (SQL editor), replacing the placeholders:
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1', 'functions_url');
--   select vault.create_secret('<service-role-key>', 'service_role_key');
-- ============================================================================

create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function public.call_edge_function(p_name text, p_body jsonb)
returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_url is null or v_key is null then
    raise warning 'SAREE3: vault secrets functions_url/service_role_key missing — skipping %', p_name;
    return;
  end if;

  perform net.http_post(
    url     := v_url || '/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body    := p_body
  );
end;
$$;
revoke all on function public.call_edge_function(text, jsonb) from public, anon, authenticated;

-- New order → dispatch
create or replace function public.orders_after_insert_dispatch()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', new.id));
  return null;
end;
$$;

create trigger orders_dispatch_on_insert
  after insert on public.orders
  for each row execute function public.orders_after_insert_dispatch();

-- Status change → client notification
create or replace function public.orders_after_status_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status or new.arrived_at is distinct from old.arrived_at then
    perform public.call_edge_function('notify-status', jsonb_build_object(
      'order_id', new.id, 'status', new.status, 'arrived', new.arrived_at is not null and old.arrived_at is null
    ));
  end if;
  return null;
end;
$$;

create trigger orders_notify_on_status
  after update on public.orders
  for each row execute function public.orders_after_status_change();

-- Re-dispatch pending orders that nobody accepted (rounds widen the radius)
create or replace function public.redispatch_pending_orders()
returns void
language plpgsql security definer set search_path = public as $$
declare
  o record;
begin
  for o in
    select id from public.orders
    where status = 'PENDING'
      and dispatch_round < 4
      and created_at < now() - interval '45 seconds'
      and created_at > now() - interval '30 minutes'
  loop
    perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', o.id));
  end loop;
end;
$$;

select cron.schedule('saree3-redispatch', '* * * * *', $$select public.redispatch_pending_orders();$$);
