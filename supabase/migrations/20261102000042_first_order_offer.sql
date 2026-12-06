-- Restaurant first-order offer: a restaurant can give X% off the food on a
-- customer's first order from it. Layla's Bite: 20%.
--
-- The restaurant funds it: the food price on the order (item_price_lbp /
-- item_price_amount) is lowered, so the captain pays the restaurant the
-- discounted price, the customer pays the captain the discounted price, and the
-- restaurant's WhatsApp order message shows the discounted total. The delivery
-- fee, the captain's payout and SAREE3's commission don't change.
--
-- "First order" = the customer has no other order from this restaurant that
-- wasn't cancelled. Only orders placed from the restaurant's menu in the app
-- (restaurant_id set) and paid by the customer count.

alter table public.restaurants
  add column if not exists first_order_off_pct int not null default 0
    check (first_order_off_pct between 0 and 90);

alter table public.orders
  add column if not exists food_discount_lbp bigint not null default 0;

-- Is this customer's next order from this restaurant their first? Returns the %.
create or replace function public.first_order_offer_pct(p_client uuid, p_restaurant uuid)
returns int language sql stable security definer set search_path = public as $$
  select case
    when p_client is null or p_restaurant is null then 0
    when exists (
      select 1 from public.orders o
       where o.client_id = p_client and o.restaurant_id = p_restaurant and o.status <> 'CANCELLED'
    ) then 0
    else coalesce((select r.first_order_off_pct from public.restaurants r
                    where r.id = p_restaurant and r.is_active), 0)
  end;
$$;
revoke execute on function public.first_order_offer_pct(uuid, uuid) from public, anon, authenticated;

-- For the app: the offer the signed-in customer would get at this restaurant (0 = none).
create or replace function public.my_first_order_offer(p_restaurant uuid)
returns int language sql stable security definer set search_path = public as $$
  select public.first_order_offer_pct(auth.uid(), p_restaurant);
$$;
grant execute on function public.my_first_order_offer(uuid) to authenticated;

-- Runs after the price is worked out (orders_before_insert, zz_orders_compute_total,
-- zz_orders_private) and before points (zzz_orders_points). Triggers fire by name.
create or replace function public.orders_first_order_offer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pct  int;
  v_disc bigint;
  v_rate numeric;
begin
  new.food_discount_lbp := 0;
  if new.restaurant_id is null or new.client_id is null or new.billing_mode <> 'CUSTOMER'
     or coalesce(new.item_price_lbp, 0) <= 0 then
    return new;
  end if;
  -- Two orders at once from the same customer can't both be "first".
  perform pg_advisory_xact_lock(hashtext('first-order:' || new.client_id::text || ':' || new.restaurant_id::text));
  v_pct := public.first_order_offer_pct(new.client_id, new.restaurant_id);
  if v_pct <= 0 then
    return new;
  end if;
  -- Rounded to the nearest 1,000 L.L.
  v_disc := (round(new.item_price_lbp * v_pct / 100.0 / 1000) * 1000)::bigint;
  v_disc := least(v_disc, new.item_price_lbp);
  if v_disc <= 0 then
    return new;
  end if;
  new.food_discount_lbp := v_disc;
  new.item_price_lbp    := new.item_price_lbp - v_disc;
  if new.item_currency = 'USD' then
    select greatest(coalesce(usd_rate_lbp, 89500), 1) into v_rate from public.app_settings where id = 1;
    new.item_price_amount := round(new.item_price_lbp / coalesce(v_rate, 89500), 2);
  else
    new.item_price_amount := new.item_price_lbp;
  end if;
  new.total_lbp := coalesce(new.item_price_lbp, 0) + coalesce(new.tip_lbp, 0)
                 + coalesce(new.delivery_fee_lbp, 0) - coalesce(new.discount_lbp, 0);
  return new;
end;
$$;
drop trigger if exists zzy_orders_first_order_offer on public.orders;
create trigger zzy_orders_first_order_offer before insert on public.orders
  for each row execute function public.orders_first_order_offer();

-- Layla's Bite: 20% off the food on the first order.
update public.restaurants set first_order_off_pct = 20 where slug = 'laylas-bite';
