-- Laundry (C&S): two trips, booked by themselves.
--  1. The customer picks items from the price list and orders. The order is turned around: the captain
--     collects the clothes FROM the customer and brings them TO the laundry. Nothing to collect but the
--     trip's delivery fee.
--  2. When the clothes are ready, the laundry taps "Ready" in its shop app with the final bill. A
--     return trip is booked by itself: laundry → customer, the captain collects the bill + delivery fee.
alter table public.restaurants add column if not exists flow text not null default 'delivery'
  check (flow in ('delivery', 'laundry'));
alter table public.restaurants add column if not exists merchant_id uuid references public.merchants (id) on delete set null;

alter table public.orders add column if not exists laundry_restaurant_id uuid references public.restaurants (id) on delete set null;
alter table public.orders add column if not exists laundry_stage text check (laundry_stage in ('TO_LAUNDRY', 'RETURN_BOOKED', 'RETURN'));
alter table public.orders add column if not exists laundry_of uuid references public.orders (id) on delete set null;
alter table public.orders add column if not exists laundry_total_lbp bigint;
alter table public.orders add column if not exists laundry_customer_name text;
alter table public.orders add column if not exists laundry_customer_phone text;

update public.restaurants set flow = 'laundry', is_active = true,
       merchant_id = (select id from public.merchants where id = '0e850b0c-573f-4203-a6ce-c2146f521088')
 where slug = 'cs-laundry';

-- Runs before orders_before_insert (alphabetical): turns a laundry basket into trip 1.
create or replace function public.orders_laundry_turnaround()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.restaurants;
  m public.merchants;
  rate numeric := greatest(coalesce((select usd_rate_lbp from public.app_settings where id = 1), 89500), 1);
begin
  if new.restaurant_id is null or new.laundry_stage is not null then return new; end if;
  select * into r from public.restaurants where id = new.restaurant_id;
  if r.flow is distinct from 'laundry' then return new; end if;
  select * into m from public.merchants where id = r.merchant_id;

  new.laundry_restaurant_id := r.id;
  new.laundry_stage := 'TO_LAUNDRY';
  new.laundry_total_lbp := round(coalesce(new.item_price_amount, 0) * case when new.item_currency = 'USD' then rate else 1 end);
  new.laundry_customer_name := new.recipient_name;
  new.laundry_customer_phone := new.recipient_phone;
  -- Customer's place → laundry.
  new.pickup_address := new.dropoff_address;
  new.pickup_lat := new.dropoff_lat;
  new.pickup_lng := new.dropoff_lng;
  new.dropoff_address := coalesce(nullif(btrim(r.address), ''), r.name);
  new.dropoff_lat := r.lat;
  new.dropoff_lng := r.lng;
  new.recipient_name := coalesce(r.name_ar, r.name);
  new.recipient_phone := coalesce(m.phone, new.recipient_phone);
  new.service_type := 'PICKUP_DROPOFF';
  new.store_name := null;
  new.item_price_amount := 0;            -- paid on the way back
  new.item_currency := 'LBP';
  new.restaurant_id := null;             -- not a kitchen order: no "waiting for the restaurant"
  new.package_notes := '🧺 غسيل: خود التياب من الزبون لـ ' || coalesce(r.name_ar, r.name)
                       || coalesce(' · ' || nullif(btrim(new.package_notes), ''), '');
  return new;
end;
$$;
drop trigger if exists ab_orders_laundry on public.orders;
create trigger ab_orders_laundry before insert on public.orders
  for each row execute function public.orders_laundry_turnaround();

-- The laundry's list: clothes on the way to it or with it, not sent back yet.
create or replace function public.laundry_orders()
returns table (id uuid, status text, created_at timestamptz, customer_name text, pickup_address text,
               cart_items jsonb, total_lbp bigint, notes text)
language sql stable security definer set search_path = public as $$
  select o.id, o.status::text, o.created_at, o.laundry_customer_name, o.pickup_address,
         to_jsonb(o.cart_items), o.laundry_total_lbp, o.package_notes
    from public.orders o join public.restaurants r on r.id = o.laundry_restaurant_id
   where o.laundry_stage = 'TO_LAUNDRY' and o.status <> 'CANCELLED'
     and o.created_at > now() - interval '30 days'
     and (r.merchant_id = auth.uid() or public.is_admin())
   order by o.created_at desc;
$$;

-- "Ready": books the return trip with the final bill.
create or replace function public.laundry_ready(p_order uuid, p_total_lbp bigint)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  r public.restaurants;
  v_id uuid;
begin
  select * into o from public.orders where id = p_order for update;
  select * into r from public.restaurants where id = o.laundry_restaurant_id;
  if o.id is null or r.id is null or not (r.merchant_id = auth.uid() or public.is_admin()) then
    raise exception 'NOT_ALLOWED';
  end if;
  if o.laundry_stage <> 'TO_LAUNDRY' then raise exception 'ALREADY_SENT'; end if;
  if o.status <> 'COMPLETED' then raise exception 'NOT_AT_LAUNDRY_YET'; end if;
  if p_total_lbp is null or p_total_lbp < 0 then raise exception 'MISSING_FIELD:item_price_amount'; end if;

  perform set_config('saree3.trusted', 'on', true);
  insert into public.orders (client_id, service_type, pickup_address, pickup_lat, pickup_lng,
                             dropoff_address, dropoff_lat, dropoff_lng, recipient_name, recipient_phone,
                             item_price_amount, item_currency, package_notes, payment_method,
                             laundry_restaurant_id, laundry_stage, laundry_of, laundry_total_lbp, cart_items)
  values (o.client_id, 'PICKUP_DROPOFF', o.dropoff_address, o.dropoff_lat, o.dropoff_lng,
          o.pickup_address, o.pickup_lat, o.pickup_lng, o.laundry_customer_name, o.laundry_customer_phone,
          p_total_lbp, 'LBP', '🧺 رجعة غسيل من ' || coalesce(r.name_ar, r.name) || ' · قبّض الفاتورة', 'CASH',
          r.id, 'RETURN', o.id, p_total_lbp, o.cart_items)
  returning id into v_id;
  update public.orders set laundry_stage = 'RETURN_BOOKED' where id = o.id;
  return v_id;
end;
$$;
revoke all on function public.laundry_orders() from public, anon;
revoke all on function public.laundry_ready(uuid, bigint) from public, anon;
grant execute on function public.laundry_orders() to authenticated;
grant execute on function public.laundry_ready(uuid, bigint) to authenticated;
