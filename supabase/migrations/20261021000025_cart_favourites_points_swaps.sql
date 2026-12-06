-- Cart & checkout, favourites, points, "order again" and item swaps.
--
-- Money still moves in LBP exactly as before. Points only ever lower the
-- delivery fee (in whole dollars), the same way the 2nd-order offer does, so
-- the captain's payout never changes: SAREE3 absorbs it.

-- 1. Orders remember the cart -------------------------------------------------
alter table public.orders
  add column if not exists restaurant_id  uuid references public.restaurants (id) on delete set null,
  add column if not exists cart_items     jsonb,   -- [{ "id": menu item, "qty": n, "name": "…", "price_lbp": n }]
  add column if not exists if_unavailable text check (if_unavailable in ('CALL', 'REPLACE', 'REMOVE')),
  add column if not exists use_points     boolean not null default false,
  add column if not exists points_used    int not null default 0,
  add column if not exists points_earned  int not null default 0;

create index if not exists orders_client_restaurant_idx on public.orders (client_id, restaurant_id, created_at desc)
  where restaurant_id is not null;

-- 2. Favourites ---------------------------------------------------------------
create table if not exists public.favorites (
  id            bigint generated always as identity primary key,
  client_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  restaurant_id uuid references public.restaurants (id) on delete cascade,
  menu_item_id  uuid references public.menu_items (id) on delete cascade,
  created_at    timestamptz not null default now(),
  check ((restaurant_id is null) <> (menu_item_id is null))
);
create unique index if not exists favorites_restaurant_uq on public.favorites (client_id, restaurant_id) where restaurant_id is not null;
create unique index if not exists favorites_item_uq on public.favorites (client_id, menu_item_id) where menu_item_id is not null;
alter table public.favorites enable row level security;
drop policy if exists "favorites: own" on public.favorites;
create policy "favorites: own" on public.favorites
  for all using (client_id = auth.uid()) with check (client_id = auth.uid());

-- 3. Points -------------------------------------------------------------------
alter table public.app_settings add column if not exists points_enabled     boolean not null default true;
alter table public.app_settings add column if not exists points_per_usd     int not null default 10;   -- earned per $1 of delivery paid
alter table public.app_settings add column if not exists points_per_usd_off int not null default 100;  -- points for $1 off delivery

create table if not exists public.points_ledger (
  id         bigint generated always as identity primary key,
  client_id  uuid not null references public.profiles (id) on delete cascade,
  order_id   uuid references public.orders (id) on delete set null,
  points     int not null,
  reason     text not null check (reason in ('EARN', 'REDEEM', 'REFUND', 'ADJUST')),
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists points_ledger_client_idx on public.points_ledger (client_id, created_at desc);
create unique index if not exists points_ledger_once_per_order on public.points_ledger (order_id, reason)
  where order_id is not null and reason in ('EARN', 'REDEEM', 'REFUND');
alter table public.points_ledger enable row level security;
drop policy if exists "points: client reads own" on public.points_ledger;
create policy "points: client reads own" on public.points_ledger for select using (client_id = auth.uid());
drop policy if exists "points: admin all" on public.points_ledger;
create policy "points: admin all" on public.points_ledger for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.points_balance(p_client uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(points), 0)::int from public.points_ledger where client_id = p_client;
$$;

create or replace function public.my_points()
returns int language sql stable security definer set search_path = public as $$
  select public.points_balance(auth.uid());
$$;
revoke execute on function public.points_balance(uuid) from public, anon, authenticated;
grant execute on function public.my_points() to authenticated;

-- "Use my points" on a new order: whole dollars off the delivery fee, as many
-- as the balance and the fee allow. Runs after the price is worked out
-- (orders_before_insert, zz_orders_compute_total, zz_orders_private).
create or replace function public.orders_points_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s        public.app_settings;
  v_bal    int;
  v_dollar bigint;
  v_room   bigint;
  v_blocks int;
begin
  new.points_used   := 0;
  new.points_earned := 0;
  if not coalesce(new.use_points, false) then
    return new;
  end if;
  select * into s from public.app_settings where id = 1;
  if not coalesce(s.points_enabled, false) or new.billing_mode <> 'CUSTOMER' or new.client_id is null
     or coalesce(s.points_per_usd_off, 0) <= 0 then
    new.use_points := false;
    return new;
  end if;
  -- Two orders at once can't spend the same points.
  perform pg_advisory_xact_lock(hashtext('points:' || new.client_id::text));
  v_bal    := public.points_balance(new.client_id);
  v_dollar := greatest(round(s.usd_rate_lbp), 1)::bigint;
  v_room   := greatest(coalesce(new.delivery_fee_lbp, 0) - coalesce(new.discount_lbp, 0), 0);
  v_blocks := least(floor(v_bal::numeric / s.points_per_usd_off), floor(v_room::numeric / v_dollar))::int;
  if v_blocks <= 0 then
    new.use_points := false;
    return new;
  end if;
  new.points_used     := v_blocks * s.points_per_usd_off;
  new.discount_lbp    := coalesce(new.discount_lbp, 0) + v_blocks * v_dollar;
  new.discount_reason := coalesce(new.discount_reason, 'POINTS');
  new.total_lbp := coalesce(new.item_price_lbp, 0) + coalesce(new.tip_lbp, 0)
                 + coalesce(new.delivery_fee_lbp, 0) - coalesce(new.discount_lbp, 0);
  return new;
end;
$$;
drop trigger if exists zzz_orders_points on public.orders;
create trigger zzz_orders_points before insert on public.orders
  for each row execute function public.orders_points_before_insert();

create or replace function public.orders_points_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.points_used > 0 then
    insert into public.points_ledger (client_id, order_id, points, reason)
    values (new.client_id, new.id, -new.points_used, 'REDEEM')
    on conflict do nothing;
  end if;
  return null;
end;
$$;
drop trigger if exists orders_points_redeem on public.orders;
create trigger orders_points_redeem after insert on public.orders
  for each row execute function public.orders_points_after_insert();

-- Delivered → points earned on the delivery fee paid. Cancelled → spent points come back.
create or replace function public.orders_points_after_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s     public.app_settings;
  v_pts int;
begin
  if new.status is not distinct from old.status then
    return null;
  end if;
  select * into s from public.app_settings where id = 1;

  if new.status = 'COMPLETED' and coalesce(s.points_enabled, false) and new.billing_mode = 'CUSTOMER'
     and new.booked_contact_id is null and new.client_id is not null then
    v_pts := floor(greatest(coalesce(new.delivery_fee_lbp, 0) - coalesce(new.discount_lbp, 0), 0)::numeric
                   / greatest(s.usd_rate_lbp, 1) * coalesce(s.points_per_usd, 0))::int;
    if v_pts > 0 then
      insert into public.points_ledger (client_id, order_id, points, reason)
      values (new.client_id, new.id, v_pts, 'EARN')
      on conflict do nothing;
      update public.orders set points_earned = v_pts where id = new.id;
    end if;
  elsif new.status = 'CANCELLED' and new.points_used > 0 then
    insert into public.points_ledger (client_id, order_id, points, reason)
    values (new.client_id, new.id, new.points_used, 'REFUND')
    on conflict do nothing;
  end if;
  return null;
end;
$$;
drop trigger if exists orders_points_on_status on public.orders;
create trigger orders_points_on_status after update on public.orders
  for each row execute function public.orders_points_after_status();

-- 4. Item swaps (something is sold out at the shop) ---------------------------
create table if not exists public.order_substitutions (
  id                    bigint generated always as identity primary key,
  order_id              uuid not null references public.orders (id) on delete cascade,
  driver_id             uuid not null references public.profiles (id),
  missing               text not null,
  missing_price_lbp     bigint not null default 0,
  replacement           text,           -- null = nothing similar: remove the item
  replacement_price_lbp bigint not null default 0,
  status                text not null default 'PENDING' check (status in ('PENDING', 'ACCEPTED', 'DECLINED')),
  auto                  boolean not null default false,   -- decided by the customer's "if unavailable" choice
  created_at            timestamptz not null default now(),
  answered_at           timestamptz
);
create index if not exists order_substitutions_order_idx on public.order_substitutions (order_id, created_at);
alter table public.order_substitutions enable row level security;
drop policy if exists "swaps: order people read" on public.order_substitutions;
create policy "swaps: order people read" on public.order_substitutions for select using (
  public.is_admin() or exists (
    select 1 from public.orders o
     where o.id = order_id and (o.client_id = auth.uid() or o.driver_id = auth.uid())
  )
);
do $$ begin
  alter publication supabase_realtime add table public.order_substitutions;
exception when others then null;
end $$;

-- Writes the decision into the order: the notes the captain and the restaurant
-- read, and the goods price (the total follows via zz_orders_compute_total).
create or replace function public.apply_substitution(p_sub public.order_substitutions)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_line  text;
  v_delta bigint;
  r       numeric;
begin
  select usd_rate_lbp into r from public.app_settings where id = 1;
  if p_sub.status = 'ACCEPTED' and p_sub.replacement is not null then
    v_line  := '🔄 ' || p_sub.missing || ' ← ' || p_sub.replacement;
    v_delta := p_sub.replacement_price_lbp - p_sub.missing_price_lbp;
  else
    v_line  := '❌ ' || p_sub.missing;
    v_delta := -p_sub.missing_price_lbp;
  end if;
  update public.orders o
     set package_notes     = coalesce(o.package_notes, '') || E'\n' || v_line,
         item_price_lbp    = greatest(o.item_price_lbp + v_delta, 0),
         item_price_amount = case when o.item_currency = 'USD'
                                  then round(greatest(o.item_price_lbp + v_delta, 0)::numeric / greatest(coalesce(r, 89500), 1), 2)
                                  else greatest(o.item_price_lbp + v_delta, 0) end
   where o.id = p_sub.order_id;
end;
$$;
revoke execute on function public.apply_substitution(public.order_substitutions) from public, anon, authenticated;

-- The captain, at the shop: "X isn't available, Y instead (price)?" or "nothing similar".
create or replace function public.propose_substitution(
  p_order_id uuid, p_missing text, p_missing_price_lbp bigint,
  p_replacement text, p_replacement_amount numeric, p_currency text default 'LBP'
) returns public.order_substitutions
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_sub   public.order_substitutions;
  r       numeric;
  v_price bigint;
  v_auto  boolean;
begin
  select * into v_order from public.orders where id = p_order_id and driver_id = auth.uid() for update;
  if v_order.id is null then raise exception 'NOT_YOUR_ORDER'; end if;
  if v_order.status not in ('ASSIGNED', 'PICKED_UP') or v_order.service_type <> 'STORE_ORDER' then
    raise exception 'INVALID_STATUS';
  end if;
  if nullif(trim(coalesce(p_missing, '')), '') is null or length(p_missing) > 200 or length(coalesce(p_replacement, '')) > 200 then
    raise exception 'MISSING_FIELD:missing';
  end if;
  if (select count(*) from public.order_substitutions where order_id = p_order_id) >= 20 then
    raise exception 'TOO_MANY';
  end if;
  select usd_rate_lbp into r from public.app_settings where id = 1;
  v_price := round(greatest(coalesce(p_replacement_amount, 0), 0)
                   * case when p_currency = 'USD' then greatest(coalesce(r, 89500), 1) else 1 end)::bigint;
  p_replacement := nullif(trim(coalesce(p_replacement, '')), '');
  -- The customer already said what to do: "replace with something similar" / "remove it".
  v_auto := (v_order.if_unavailable = 'REPLACE')
         or (v_order.if_unavailable = 'REMOVE' and p_replacement is null);

  insert into public.order_substitutions (order_id, driver_id, missing, missing_price_lbp, replacement, replacement_price_lbp, status, auto, answered_at)
  values (p_order_id, auth.uid(), trim(p_missing), greatest(coalesce(p_missing_price_lbp, 0), 0), p_replacement,
          case when p_replacement is null then 0 else v_price end,
          case when v_auto then (case when p_replacement is null then 'DECLINED' else 'ACCEPTED' end) else 'PENDING' end,
          v_auto, case when v_auto then now() end)
  returning * into v_sub;

  if v_sub.status <> 'PENDING' then
    perform public.apply_substitution(v_sub);
  end if;
  perform public.call_edge_function('notify-status', jsonb_build_object(
    'order_id', p_order_id, 'status', 'SWAP', 'swap_status', v_sub.status));
  return v_sub;
end;
$$;
grant execute on function public.propose_substitution(uuid, text, bigint, text, numeric, text) to authenticated;

-- The customer answers: take the replacement, or remove the item.
create or replace function public.answer_substitution(p_id bigint, p_accept boolean)
returns public.order_substitutions
language plpgsql security definer set search_path = public as $$
declare
  v_sub   public.order_substitutions;
  v_order public.orders;
begin
  select * into v_sub from public.order_substitutions where id = p_id for update;
  if v_sub.id is null then raise exception 'NOT_FOUND'; end if;
  select * into v_order from public.orders where id = v_sub.order_id;
  if v_order.client_id is distinct from auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
  if v_sub.status <> 'PENDING' then return v_sub; end if;
  if v_order.status not in ('ASSIGNED', 'PICKED_UP') then raise exception 'INVALID_STATUS'; end if;

  update public.order_substitutions
     set status = case when p_accept and replacement is not null then 'ACCEPTED' else 'DECLINED' end,
         answered_at = now()
   where id = p_id
  returning * into v_sub;
  perform public.apply_substitution(v_sub);
  perform public.call_edge_function('notify-status', jsonb_build_object(
    'order_id', v_sub.order_id, 'status', 'SWAP_ANSWER', 'swap_status', v_sub.status));
  return v_sub;
end;
$$;
grant execute on function public.answer_substitution(bigint, boolean) to authenticated;
