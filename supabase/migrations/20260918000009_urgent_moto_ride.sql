-- SAREE3 · URGENT is now an urgent moto ride: a motorcycle captain picks up a person and drives them
-- to their destination. The price is the fare only (no goods value), there is no recipient,
-- no parcel photos, shops can't book it, and only motorcycle captains receive it.

create or replace function public.orders_before_insert()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  q record;
begin
  if not public.is_trusted() then
    new.client_id := auth.uid();
  end if;

  -- Orders placed by a shop/company go on its monthly account.
  if exists (select 1 from public.merchants where id = new.client_id) then
    if not exists (select 1 from public.merchants where id = new.client_id and is_approved) then
      raise exception 'MERCHANT_PENDING_APPROVAL';
    end if;
    new.merchant_id  := new.client_id;
    new.billing_mode := 'MERCHANT_ACCOUNT';
    new.payment_method := 'CASH';        -- the driver collects the invoice value (0 if already paid)
    new.package_notes := coalesce(nullif(trim(coalesce(new.package_notes, '')), ''),
                                  (select 'Order · ' || business_name from public.merchants where id = new.client_id));
  else
    new.merchant_id  := null;
    new.billing_mode := 'CUSTOMER';
  end if;

  -- URGENT = urgent moto ride: a captain picks up a person and drives them. No goods, no recipient.
  if new.service_type = 'URGENT' then
    if new.billing_mode = 'MERCHANT_ACCOUNT' then
      raise exception 'RIDE_NOT_FOR_SHOPS';
    end if;
    new.package_notes     := coalesce(nullif(trim(coalesce(new.package_notes, '')), ''), '🏍️');
    new.recipient_name    := null;
    new.recipient_phone   := null;
    new.store_name        := null;
    new.item_price_amount := 0;
  end if;

  -- Every field needed to take the order is required (checked here, not only in the app).
  if nullif(trim(coalesce(new.pickup_address, '')), '') is null then raise exception 'MISSING_FIELD:pickup_address'; end if;
  if nullif(trim(coalesce(new.dropoff_address, '')), '') is null then raise exception 'MISSING_FIELD:dropoff_address'; end if;
  if nullif(trim(coalesce(new.package_notes, '')), '') is null then raise exception 'MISSING_FIELD:package_notes'; end if;
  if new.service_type <> 'URGENT' then
    if nullif(trim(coalesce(new.recipient_name, '')), '') is null then raise exception 'MISSING_FIELD:recipient_name'; end if;
    if length(regexp_replace(coalesce(new.recipient_phone, ''), '\D', '', 'g')) < 7 then raise exception 'MISSING_FIELD:recipient_phone'; end if;
  end if;
  if new.item_price_amount is null or new.item_price_amount < 0 then raise exception 'MISSING_FIELD:item_price_amount'; end if;
  if new.service_type = 'STORE_ORDER' and nullif(trim(coalesce(new.store_name, '')), '') is null then
    raise exception 'MISSING_FIELD:store_name';
  end if;
  if new.payment_method in ('WHISH', 'OMT') and length(regexp_replace(coalesce(new.payer_wallet_phone, ''), '\D', '', 'g')) < 7 then
    raise exception 'MISSING_FIELD:payer_wallet_phone';
  end if;
  if new.payment_method = 'CASH' then
    new.payer_wallet_phone := null;
  end if;

  select * into q from public.quote_order(
    new.service_type, new.pickup_lat, new.pickup_lng, new.dropoff_lat, new.dropoff_lng,
    new.item_price_amount, new.item_currency, new.promo_code, new.client_id, now()
  );

  if q.promo_error is not null then
    new.promo_code := null;              -- invalid codes are silently dropped
  end if;
  if q.discount_reason is distinct from 'PROMO' then
    new.promo_code := null;
  end if;

  new.delivery_fee_lbp  := q.delivery_fee_lbp;
  new.discount_lbp      := q.discount_lbp;
  new.discount_reason   := q.discount_reason;
  new.item_price_lbp    := q.item_price_lbp;
  new.commission_lbp    := q.commission_lbp;
  new.driver_payout_lbp := q.driver_payout_lbp;
  new.distance_km       := q.distance_km;
  new.pickup_zone_id    := q.pickup_zone_id;
  new.dropoff_zone_id   := q.dropoff_zone_id;
  new.tip_lbp           := 0;
  new.dispatch_round    := 0;
  -- A driver logging a shop order on the spot gets it assigned straight away.
  if public.is_trusted() and new.logged_by_driver and new.driver_id is not null then
    new.status      := 'ASSIGNED';
    new.assigned_at := now();
  else
    new.status           := 'PENDING';
    new.driver_id        := null;
    new.logged_by_driver := false;
  end if;
  new.rating            := null;
  -- Whish/OMT: SAREE3 requests the money from payer_wallet_phone to the business number,
  -- then an admin marks it PAID.
  new.payment_status    := case when new.payment_method = 'CASH' then 'UNPAID' else 'PENDING_VERIFICATION' end;

  if new.promo_code is not null then
    update public.promo_codes set used_count = used_count + 1 where code = new.promo_code;
  end if;
  return new;
end;
$$;

create or replace function public.quote_order(
  p_service_type   text,
  p_pickup_lat     numeric, p_pickup_lng  numeric,
  p_dropoff_lat    numeric, p_dropoff_lng numeric,
  p_item_amount    numeric default 0,
  p_item_currency  text   default 'LBP',
  p_promo_code     text   default null,
  p_client_id      uuid   default null,
  p_at             timestamptz default now()
)
returns table (
  delivery_fee_lbp   bigint,
  discount_lbp       bigint,
  discount_reason    text,
  item_price_lbp     bigint,
  total_lbp          bigint,
  commission_lbp     bigint,
  driver_payout_lbp  bigint,
  distance_km        numeric,
  pickup_zone_id     text,
  dropoff_zone_id    text,
  pickup_region      text,
  dropoff_region     text,
  total_usd          numeric,
  promo_error        text
)
language plpgsql stable security definer set search_path = public as $$
declare
  s public.app_settings;
  v_client uuid := case when public.is_service_role() or public.is_trusted() then coalesce(p_client_id, auth.uid()) else auth.uid() end;
  v_km numeric;
  v_extra numeric;
  v_raw numeric;
  v_hour int;
  v_zone_flat bigint;
  v_promo public.promo_codes;
  v_completed int;
  v_free_used boolean;
  v_user_uses int;
  v_merchant public.merchants;
begin
  select * into s from public.app_settings where id = 1;

  pickup_zone_id  := public.zone_for(p_pickup_lat, p_pickup_lng);
  dropoff_zone_id := public.zone_for(p_dropoff_lat, p_dropoff_lng);
  pickup_region   := public.region_for(p_pickup_lat, p_pickup_lng);
  dropoff_region  := public.region_for(p_dropoff_lat, p_dropoff_lng);

  v_km := round(public.haversine_km(p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng) * s.road_factor, 2);
  distance_km := v_km;

  select max(z.flat_price_lbp) into v_zone_flat
    from public.zones z
   where z.id in (pickup_zone_id, dropoff_zone_id) and z.flat_price_lbp is not null;

  -- 1) Beirut zone → flat 300,000   2) admin zone override   3) Greater Beirut flat   4) per-km
  if pickup_region = 'BEIRUT' and dropoff_region = 'BEIRUT' then
    v_raw := s.beirut_flat_lbp;
  elsif v_zone_flat is not null then
    v_raw := v_zone_flat;
  elsif pickup_region in ('BEIRUT', 'GREATER_BEIRUT') and dropoff_region in ('BEIRUT', 'GREATER_BEIRUT') then
    v_raw := s.greater_beirut_flat_lbp;
  else
    v_extra := greatest(v_km - s.outside_free_km, 0);
    v_raw := s.outside_base_lbp
           + least(v_extra, s.near_km_band) * s.per_km_near_lbp
           + greatest(v_extra - s.near_km_band, 0) * s.per_km_far_lbp;
    v_raw := greatest(v_raw, s.greater_beirut_flat_lbp);
  end if;

  if p_service_type = 'URGENT' then
    v_raw := v_raw + s.urgent_surcharge_lbp;
  elsif p_service_type = 'STORE_ORDER' then
    v_raw := v_raw + s.store_order_surcharge_lbp;
  end if;

  v_hour := extract(hour from (p_at at time zone 'Asia/Beirut'));
  if s.night_surcharge_pct > 0 and v_hour < 6 then
    v_raw := v_raw * (1 + s.night_surcharge_pct / 100);
  end if;

  delivery_fee_lbp  := (ceil(v_raw / s.round_to_lbp) * s.round_to_lbp)::bigint;

  -- Shops/companies on a monthly account: optional negotiated flat fee, no consumer promos.
  select * into v_merchant from public.merchants where id = v_client;
  if v_merchant.id is not null and v_merchant.delivery_fee_override_lbp is not null then
    delivery_fee_lbp := v_merchant.delivery_fee_override_lbp;
  end if;
  -- Driver payout is always based on the full fee; SAREE3 absorbs discounts.
  driver_payout_lbp := (round(delivery_fee_lbp * s.driver_share_pct / 100 / 5000) * 5000)::bigint;
  commission_lbp    := delivery_fee_lbp - driver_payout_lbp;
  -- Goods value (any service): typed in USD or LBP, stored in LBP.
  item_price_lbp    := round(greatest(case when p_service_type = 'URGENT' then 0 else coalesce(p_item_amount, 0) end, 0)
                       * case when p_item_currency = 'USD' then s.usd_rate_lbp else 1 end)::bigint;
  discount_lbp      := 0;

  -- Launch offer: the client's 2nd order has a free delivery fee.
  if s.second_order_free and v_client is not null and v_merchant.id is null then
    select count(*) into v_completed from public.orders o
     where o.client_id = v_client and o.status = 'COMPLETED';
    select exists (select 1 from public.orders o
                    where o.client_id = v_client and o.discount_reason = 'SECOND_ORDER_FREE'
                      and o.status <> 'CANCELLED') into v_free_used;
    if v_completed = 1 and not v_free_used then
      discount_lbp    := delivery_fee_lbp;
      discount_reason := 'SECOND_ORDER_FREE';
    end if;
  end if;

  -- Promo code (only if it beats the automatic discount)
  if p_promo_code is not null and length(trim(p_promo_code)) > 0 and v_merchant.id is null then
    select * into v_promo from public.promo_codes where code = upper(trim(p_promo_code));
    if v_promo.code is null or not v_promo.is_active then
      promo_error := 'INVALID';
    elsif v_promo.valid_until is not null and v_promo.valid_until < now() then
      promo_error := 'EXPIRED';
    elsif v_promo.max_uses is not null and v_promo.used_count >= v_promo.max_uses then
      promo_error := 'EXHAUSTED';
    else
      select count(*) into v_user_uses from public.orders o
       where o.client_id = v_client and o.promo_code = v_promo.code and o.status <> 'CANCELLED';
      if v_user_uses >= v_promo.per_user_limit then
        promo_error := 'ALREADY_USED';
      else
        if v_promo.discount_type = 'PERCENT' then
          v_raw := round(delivery_fee_lbp * least(v_promo.discount_value, 100) / 100.0);
        else
          v_raw := least(v_promo.discount_value, delivery_fee_lbp);
        end if;
        if v_raw > discount_lbp then
          discount_lbp    := v_raw::bigint;
          discount_reason := 'PROMO';
        end if;
      end if;
    end if;
  end if;

  total_lbp := item_price_lbp + delivery_fee_lbp - discount_lbp;
  total_usd := round(total_lbp::numeric / s.usd_rate_lbp, 2);
  return next;
end;
$$;

create or replace function public.advance_order(p_order_id uuid, p_step text, p_proof_path text default null)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_require_proof boolean;
begin
  select require_proof_of_delivery into v_require_proof from public.app_settings where id = 1;
  select * into v_order from public.orders where id = p_order_id and driver_id = auth.uid() for update;
  if v_order.id is null then
    raise exception 'NOT_YOUR_ORDER';
  end if;

  if p_step in ('PICKED_UP', 'COMPLETED') and v_require_proof
     and v_order.service_type <> 'URGENT'
     and p_proof_path is null then
    raise exception 'PROOF_REQUIRED';
  end if;

  if p_step = 'ARRIVED' and v_order.status = 'ASSIGNED' then
    update public.orders set arrived_at = coalesce(arrived_at, now())
     where id = p_order_id returning * into v_order;
  elsif p_step = 'PICKED_UP' and v_order.status = 'ASSIGNED' then
    update public.orders
       set status = 'PICKED_UP', picked_up_at = now(), arrived_at = coalesce(arrived_at, now()),
           pickup_proof_path = coalesce(p_proof_path, pickup_proof_path)
     where id = p_order_id returning * into v_order;
  elsif p_step = 'COMPLETED' and v_order.status = 'PICKED_UP' then
    update public.orders
       set status = 'COMPLETED', completed_at = now(),
           dropoff_proof_path = coalesce(p_proof_path, dropoff_proof_path),
           payment_status = case when payment_method = 'CASH' then 'PAID' else payment_status end
     where id = p_order_id returning * into v_order;
    perform public.settle_completed_order(v_order);
  else
    raise exception 'INVALID_STEP % from %', p_step, v_order.status;
  end if;

  return v_order;
end;
$$;

create or replace function public.nearby_drivers(p_order_id uuid, p_radius_km numeric)
returns table (driver_id uuid, distance_km numeric, same_zone boolean)
language sql stable security definer set search_path = public as $$
  select d.id,
         round(public.haversine_km(o.pickup_lat, o.pickup_lng, d.current_lat, d.current_lng), 2) as distance_km,
         (d.current_zone_id is not null and d.current_zone_id = o.pickup_zone_id) as same_zone
  from public.orders o
  join public.drivers d on d.is_online and d.is_approved and not d.is_blocked
  where o.id = p_order_id
    and d.current_lat is not null
    and d.last_seen_at > now() - interval '3 minutes'
    and public.driver_available_credit(d) > 0
    and (o.service_type <> 'URGENT' or d.vehicle_type = 'motorcycle')
    and (
      not (o.service_type = 'STORE_ORDER' and o.payment_method = 'CASH')
      or public.driver_available_credit(d) >= o.item_price_lbp
    )
    and not exists (
      select 1 from public.orders busy
      where busy.driver_id = d.id and busy.status in ('ASSIGNED', 'PICKED_UP')
    )
    and not exists (
      select 1 from public.order_offers oo where oo.order_id = o.id and oo.driver_id = d.id
    )
    and (
      (d.current_zone_id is not null and d.current_zone_id = o.pickup_zone_id)
      or public.haversine_km(o.pickup_lat, o.pickup_lng, d.current_lat, d.current_lng) <= p_radius_km
    )
  order by same_zone desc, distance_km asc
  limit 15;
$$;

-- A moto ride costs the same as a delivery (300,000 LBP inside Beirut, distance-based outside).
-- Admins can still add an extra in Admin → Pricing.
alter table public.app_settings alter column urgent_surcharge_lbp set default 0;
update public.app_settings set urgent_surcharge_lbp = 0;
