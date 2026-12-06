-- Fixes found in the app audit (October 2026).

-- 1. A captain waiting in one place kept "Online" but dropped out of dispatch after
--    3 minutes, because last_seen_at only moved when the coordinates changed.
create or replace function public.drivers_before_write()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_privileged boolean := public.is_trusted();
begin
  if tg_op = 'INSERT' and not v_privileged then
    new.is_approved := false;
    new.is_blocked := false;
    new.block_reason := null;
    new.wallet_balance_lbp := 0;
    new.credit_limit_lbp := (select default_credit_limit_lbp from public.app_settings where id = 1);
    new.rating_avg := null;
    new.rating_count := 0;
  elsif tg_op = 'UPDATE' and not v_privileged then
    if new.is_approved is distinct from old.is_approved
       or new.is_blocked is distinct from old.is_blocked
       or new.block_reason is distinct from old.block_reason
       or new.wallet_balance_lbp is distinct from old.wallet_balance_lbp
       or new.credit_limit_lbp is distinct from old.credit_limit_lbp
       or new.rating_avg is distinct from old.rating_avg
       or new.rating_count is distinct from old.rating_count then
      raise exception 'Not allowed to change these driver fields';
    end if;
  end if;

  if new.current_lat is not null and new.current_lng is not null then
    -- zone is always derived from GPS (never trusted from the client)
    new.current_zone_id := public.zone_for(new.current_lat, new.current_lng);
    -- Any write from the captain's own phone is a heartbeat, even when they
    -- haven't moved (parked at a hotspot waiting for orders).
    if tg_op = 'INSERT'
       or new.current_lat is distinct from old.current_lat
       or new.current_lng is distinct from old.current_lng
       or not v_privileged then
      new.last_seen_at := now();
    end if;
  end if;

  if new.is_online and (not new.is_approved or new.is_blocked) then
    if tg_op = 'UPDATE' and old.is_online and not v_privileged then
      new.is_online := false;        -- got blocked while online → knock offline
    elsif not v_privileged then
      raise exception using message = case when new.is_blocked then 'DRIVER_BLOCKED' else 'DRIVER_PENDING_APPROVAL' end;
    else
      new.is_online := false;
    end if;
  end if;
  return new;
end;
$$;

-- 2. Pending orders keep being offered for 30 minutes after they become due —
--    including scheduled orders (created long before) — and drivers who come
--    online late still get them. dispatch-order already caps the radius at its
--    last ring and nearby_drivers skips captains already offered the order.
create or replace function public.redispatch_pending_orders()
returns void
language plpgsql security definer set search_path = public as $$
declare
  o record;
begin
  for o in
    select id from public.orders
     where status = 'PENDING'
       and greatest(created_at, coalesce(scheduled_for - interval '15 minutes', created_at))
           between now() - interval '30 minutes' and now() - interval '45 seconds'
  loop
    perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', o.id));
  end loop;
end;
$$;

-- 3. One phone, several accounts (a captain who is also a customer): the push
--    token moves to whoever is signed in now. RLS blocked that update before.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language sql security definer set search_path = public as $$
  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (p_token, auth.uid(), p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
$$;
revoke execute on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- 4. "Order again" pre-filled the masked recipient number ("•••• 456"):
--    give the customer back their own real number.
create or replace function public.reorder_source(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'service_type',     o.service_type,
    'pickup_address',   o.pickup_address,
    'pickup_lat',       o.pickup_lat,
    'pickup_lng',       o.pickup_lng,
    'dropoff_address',  o.dropoff_address,
    'dropoff_lat',      o.dropoff_lat,
    'dropoff_lng',      o.dropoff_lng,
    'package_notes',    o.package_notes,
    'store_name',       o.store_name,
    'item_price_amount',o.item_price_amount,
    'item_currency',    o.item_currency,
    'recipient_name',   o.recipient_name,
    'recipient_phone',  coalesce(p.recipient_phone, o.recipient_phone),
    'payment_method',   o.payment_method
  )
  from public.orders o
  left join public.order_private p on p.order_id = o.id
  where o.id = p_order_id and (o.client_id = auth.uid() or public.is_admin());
$$;
grant execute on function public.reorder_source(uuid) to authenticated;

-- 5. Deleting a captain's account failed if they had ever reported a sold-out item.
alter table public.order_substitutions alter column driver_id drop not null;
alter table public.order_substitutions drop constraint if exists order_substitutions_driver_id_fkey;
alter table public.order_substitutions
  add constraint order_substitutions_driver_id_fkey
  foreign key (driver_id) references public.profiles (id) on delete set null;
