-- ============================================================================
-- SAREE3 · saved addresses · scheduled orders · reorder · cancellation reasons
--          · no double orders · admin audit trail
--
-- Nothing here changes a price or a payout. It's about the customer not
-- re-pinning the same building every week, being able to book "tomorrow at
-- 9", a double tap never creating two orders, and every admin override
-- leaving a record of who did it and why.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Saved addresses — "Home", "the office", "mum's building"
-- ---------------------------------------------------------------------------
create table if not exists public.client_addresses (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.profiles (id) on delete cascade,
  title          text not null,                       -- what the customer calls it
  kind           text not null default 'OTHER' check (kind in ('HOME', 'WORK', 'OTHER')),
  address        text not null,                       -- the line shown on the order
  lat            numeric(9, 6) not null,
  lng            numeric(9, 6) not null,
  -- the detail a captain actually needs at the door
  building       text,
  floor          text,
  apartment      text,
  landmark       text,                                -- "across from the pharmacy"
  instructions   text,                                -- "ring twice, the bell is broken"
  recipient_name  text,
  recipient_phone text,
  is_favourite   boolean not null default false,
  use_count      int not null default 0,
  last_used_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists client_addresses_owner_idx
  on public.client_addresses (client_id, is_favourite desc, last_used_at desc nulls last);

alter table public.client_addresses enable row level security;

drop policy if exists "addresses: own" on public.client_addresses;
create policy "addresses: own" on public.client_addresses
  for all using (client_id = auth.uid() or public.is_admin())
  with check (client_id = auth.uid() or public.is_admin());

create or replace function public.touch_client_address()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists client_addresses_touch on public.client_addresses;
create trigger client_addresses_touch before update on public.client_addresses
  for each row execute function public.touch_client_address();

-- The full line a captain reads: address + building/floor/flat + landmark.
create or replace function public.address_line(p_address public.client_addresses)
returns text
language sql immutable as $$
  select trim(both ' ،' from concat_ws('، ',
    nullif(trim(p_address.address), ''),
    case when nullif(trim(p_address.building), '') is not null then 'بناية ' || trim(p_address.building) end,
    case when nullif(trim(p_address.floor), '') is not null then 'طابق ' || trim(p_address.floor) end,
    case when nullif(trim(p_address.apartment), '') is not null then 'شقة ' || trim(p_address.apartment) end,
    nullif(trim(p_address.landmark), '')
  ));
$$;

-- Marks an address as used, so the list orders itself by what's actually used.
create or replace function public.use_client_address(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.client_addresses
     set use_count = use_count + 1, last_used_at = now()
   where id = p_id and client_id = auth.uid();
end;
$$;
grant execute on function public.use_client_address(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Orders: scheduling, a request id that stops duplicates, cancel reasons
-- ---------------------------------------------------------------------------
alter table public.orders add column if not exists scheduled_for     timestamptz;
alter table public.orders add column if not exists client_request_id uuid;
alter table public.orders add column if not exists cancel_reason     text;
alter table public.orders add column if not exists cancel_note       text;
alter table public.orders add column if not exists cancelled_by      uuid references public.profiles (id) on delete set null;
alter table public.orders add column if not exists repeat_of         uuid references public.orders (id) on delete set null;

-- One order per request id, per customer. A second tap hits this and fails
-- instead of booking a second captain.
create unique index if not exists orders_client_request_uidx
  on public.orders (client_id, client_request_id)
  where client_request_id is not null;

create index if not exists orders_scheduled_idx
  on public.orders (scheduled_for)
  where status = 'SCHEDULED';

-- SCHEDULED: accepted, priced, waiting for its time. No captain is pinged yet.
do $$
begin
  alter table public.orders drop constraint if exists orders_status_check;
  alter table public.orders add constraint orders_status_check
    check (status in ('SCHEDULED', 'PENDING', 'ASSIGNED', 'PICKED_UP', 'COMPLETED', 'CANCELLED'));
end $$;

alter table public.app_settings add column if not exists scheduling_enabled     boolean not null default true;
alter table public.app_settings add column if not exists schedule_lead_minutes  int     not null default 10;   -- released this early
alter table public.app_settings add column if not exists schedule_min_minutes   int     not null default 30;   -- soonest you may book ahead
alter table public.app_settings add column if not exists schedule_max_days      int     not null default 7;

-- A scheduled order must not wake the dispatcher yet.
create or replace function public.orders_after_insert_dispatch()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'SCHEDULED' then
    return null;
  end if;
  perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', new.id));
  return null;
end;
$$;

-- Keep the order's own status honest when it is booked for later.
create or replace function public.orders_schedule_guard()
returns trigger
language plpgsql set search_path = public as $$
declare
  s public.app_settings;
begin
  if new.scheduled_for is null then
    return new;
  end if;
  select * into s from public.app_settings where id = 1;
  if not coalesce(s.scheduling_enabled, true) then
    raise exception 'SCHEDULING_OFF';
  end if;
  if new.scheduled_for < now() + make_interval(mins => greatest(s.schedule_min_minutes, 1)) then
    raise exception 'SCHEDULE_TOO_SOON';
  end if;
  if new.scheduled_for > now() + make_interval(days => greatest(s.schedule_max_days, 1)) then
    raise exception 'SCHEDULE_TOO_FAR';
  end if;
  new.status := 'SCHEDULED';
  return new;
end;
$$;
drop trigger if exists orders_schedule_guard_on_insert on public.orders;
create trigger orders_schedule_guard_on_insert before insert on public.orders
  for each row execute function public.orders_schedule_guard();

-- Release scheduled orders a few minutes before their time (pg_cron, every minute).
create or replace function public.release_due_scheduled_orders()
returns void
language plpgsql security definer set search_path = public as $$
declare
  o record;
  v_lead int;
begin
  select greatest(schedule_lead_minutes, 0) into v_lead from public.app_settings where id = 1;
  for o in
    with released as (
      update public.orders
         set status = 'PENDING', dispatch_round = 0
       where status = 'SCHEDULED'
         and scheduled_for <= now() + make_interval(mins => coalesce(v_lead, 10))
      returning id
    )
    select id from released
  loop
    perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', o.id));
  end loop;
end;
$$;

do $$
begin
  perform cron.unschedule('saree3-release-scheduled');
exception when others then
  null;
end $$;
select cron.schedule('saree3-release-scheduled', '* * * * *', $$select public.release_due_scheduled_orders();$$);

-- ---------------------------------------------------------------------------
-- 3. Cancelling with a reason
-- ---------------------------------------------------------------------------
create or replace function public.cancel_order(p_order_id uuid, p_reason text, p_note text default null)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  update public.orders
     set status        = 'CANCELLED',
         cancelled_at  = now(),
         cancelled_by  = auth.uid(),
         cancel_reason = nullif(trim(coalesce(p_reason, '')), ''),
         cancel_note   = nullif(trim(coalesce(p_note, '')), '')
   where id = p_order_id
     and (client_id = auth.uid() or public.is_admin())
     and status in ('SCHEDULED', 'PENDING', 'ASSIGNED')
  returning * into v_order;

  if v_order.id is null then
    raise exception 'CANNOT_CANCEL';
  end if;

  if v_order.promo_code is not null then
    update public.promo_codes set used_count = greatest(used_count - 1, 0) where code = v_order.promo_code;
  end if;
  update public.order_offers set response = 'EXPIRED' where order_id = p_order_id and response = 'SENT';
  return v_order;
end;
$$;
grant execute on function public.cancel_order(uuid, text, text) to authenticated;

-- The old one-argument version keeps working (WhatsApp and older builds call it).
create or replace function public.cancel_order(p_order_id uuid)
returns public.orders
language sql security definer set search_path = public as $$
  select public.cancel_order(p_order_id, null, null);
$$;

-- ---------------------------------------------------------------------------
-- 4. Admin audit trail — who changed what, and why
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit (
  id         bigint generated always as identity primary key,
  actor_id   uuid references public.profiles (id) on delete set null,
  action     text not null,                 -- 'ORDER_STATUS', 'ORDER_FEE', 'DRIVER_BLOCK', …
  entity     text not null,                 -- 'orders', 'drivers', …
  entity_id  text not null,
  reason     text,
  before     jsonb,
  after      jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_entity_idx on public.admin_audit (entity, entity_id, created_at desc);
create index if not exists admin_audit_time_idx   on public.admin_audit (created_at desc);

alter table public.admin_audit enable row level security;
drop policy if exists "audit: admin reads" on public.admin_audit;
create policy "audit: admin reads" on public.admin_audit for select using (public.is_admin());
-- Rows are only ever written by the trigger below (security definer), never from the app.

create or replace function public.record_admin_change()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_action text;
  v_before jsonb;
  v_after  jsonb;
begin
  -- Only a signed-in admin acting by hand is worth recording. The dispatcher,
  -- the cron jobs and the edge functions run as the service role and are
  -- already traceable through the order's own timestamps.
  if not public.is_admin() then
    return null;
  end if;

  if tg_table_name = 'orders' then
    if new.status is distinct from old.status then
      v_action := 'ORDER_STATUS';
    elsif new.delivery_fee_lbp is distinct from old.delivery_fee_lbp then
      v_action := 'ORDER_FEE';
    elsif new.payment_status is distinct from old.payment_status then
      v_action := 'ORDER_PAYMENT';
    elsif new.driver_id is distinct from old.driver_id then
      v_action := 'ORDER_DRIVER';
    end if;
    if v_action is null then return null; end if;
    v_before := jsonb_build_object('status', old.status, 'payment_status', old.payment_status,
                                   'delivery_fee_lbp', old.delivery_fee_lbp, 'driver_id', old.driver_id);
    v_after  := jsonb_build_object('status', new.status, 'payment_status', new.payment_status,
                                   'delivery_fee_lbp', new.delivery_fee_lbp, 'driver_id', new.driver_id);
  elsif tg_table_name = 'drivers' then
    if new.is_blocked is distinct from old.is_blocked then
      v_action := 'DRIVER_BLOCK';
    elsif new.is_approved is distinct from old.is_approved then
      v_action := 'DRIVER_APPROVAL';
    elsif new.credit_limit_lbp is distinct from old.credit_limit_lbp then
      v_action := 'DRIVER_CREDIT';
    end if;
    if v_action is null then return null; end if;
    v_before := jsonb_build_object('is_blocked', old.is_blocked, 'is_approved', old.is_approved,
                                   'credit_limit_lbp', old.credit_limit_lbp);
    v_after  := jsonb_build_object('is_blocked', new.is_blocked, 'is_approved', new.is_approved,
                                   'credit_limit_lbp', new.credit_limit_lbp);
  else
    return null;
  end if;

  insert into public.admin_audit (actor_id, action, entity, entity_id, reason, before, after)
  values (auth.uid(), v_action, tg_table_name, new.id::text,
          nullif(current_setting('saree3.audit_reason', true), ''), v_before, v_after);
  return null;
end;
$$;

drop trigger if exists orders_admin_audit on public.orders;
create trigger orders_admin_audit after update on public.orders
  for each row execute function public.record_admin_change();

drop trigger if exists drivers_admin_audit on public.drivers;
create trigger drivers_admin_audit after update on public.drivers
  for each row execute function public.record_admin_change();

-- The reason travels with the change, inside the same transaction — an admin
-- screen can't set it in one request and hope it survives to the next.
create or replace function public.set_audit_reason(p_reason text)
returns void
language sql security definer set search_path = public as $$
  select set_config('saree3.audit_reason', coalesce(nullif(trim(p_reason), ''), ''), true);
$$;
revoke all on function public.set_audit_reason(text) from public, anon, authenticated;

-- Same admin actions as before, with "why" attached. The old versions still
-- work and simply record no reason.
create or replace function public.admin_override_fee(p_order_id uuid, p_fee_lbp bigint, p_reason text)
returns public.orders
language plpgsql security definer set search_path = public as $$
begin
  perform public.set_audit_reason(p_reason);
  return public.admin_override_fee(p_order_id, p_fee_lbp);
end;
$$;

create or replace function public.admin_verify_payment(p_order_id uuid, p_approve boolean, p_reason text)
returns public.orders
language plpgsql security definer set search_path = public as $$
begin
  perform public.set_audit_reason(p_reason);
  return public.admin_verify_payment(p_order_id, p_approve);
end;
$$;

create or replace function public.admin_assign_order(p_order_id uuid, p_driver_id uuid, p_reason text)
returns public.orders
language plpgsql security definer set search_path = public as $$
begin
  perform public.set_audit_reason(p_reason);
  return public.admin_assign_order(p_order_id, p_driver_id);
end;
$$;

create or replace function public.admin_set_driver(
  p_driver_id uuid, p_approved boolean, p_blocked boolean, p_credit_limit_lbp bigint, p_reason text)
returns public.drivers
language plpgsql security definer set search_path = public as $$
begin
  perform public.set_audit_reason(p_reason);
  return public.admin_set_driver(p_driver_id, p_approved, p_blocked, p_credit_limit_lbp);
end;
$$;

grant execute on function public.admin_override_fee(uuid, bigint, text)                to authenticated;
grant execute on function public.admin_verify_payment(uuid, boolean, text)             to authenticated;
grant execute on function public.admin_assign_order(uuid, uuid, text)                  to authenticated;
grant execute on function public.admin_set_driver(uuid, boolean, boolean, bigint, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reorder — the details of a past order, re-checked against today's prices
-- ---------------------------------------------------------------------------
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
    'recipient_phone',  o.recipient_phone,
    'payment_method',   o.payment_method
  )
  from public.orders o
  where o.id = p_order_id and (o.client_id = auth.uid() or public.is_admin());
$$;
grant execute on function public.reorder_source(uuid) to authenticated;

comment on table public.client_addresses is 'Addresses a customer saved, so the captain gets the floor and the landmark, not just a pin.';
comment on column public.orders.client_request_id is 'Made by the app once per order screen: a double tap cannot create two orders.';
comment on column public.orders.scheduled_for is 'Booked for later. The order sits in SCHEDULED until pg_cron releases it.';
