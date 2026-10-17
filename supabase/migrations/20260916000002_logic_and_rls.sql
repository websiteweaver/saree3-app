-- ============================================================================
-- SAREE3 · business logic (pricing, promos, dispatch, wallet, ratings) + RLS
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.haversine_km(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric)
returns numeric
language sql immutable parallel safe as $$
  select (6371 * 2 * asin(sqrt(
    power(sin(radians((lat2 - lat1)::float8) / 2), 2) +
    cos(radians(lat1::float8)) * cos(radians(lat2::float8)) *
    power(sin(radians((lng2 - lng1)::float8) / 2), 2)
  )))::numeric;
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_service_role()
returns boolean
language sql stable as $$
  select coalesce(auth.role(), '') = 'service_role';
$$;

-- Trusted internal code path (set inside SECURITY DEFINER functions only; not reachable from the API).
create or replace function public.is_trusted()
returns boolean
language sql stable as $$
  select public.is_service_role() or public.is_admin() or coalesce(current_setting('saree3.trusted', true), '') = 'on';
$$;

create or replace function public.enter_trusted()
returns void
language sql as $$
  select set_config('saree3.trusted', 'on', true);
$$;
revoke all on function public.enter_trusted() from public, anon, authenticated;

-- Nearest active zone whose radius covers the point (null if none).
create or replace function public.zone_for(p_lat numeric, p_lng numeric)
returns text
language sql stable set search_path = public as $$
  select z.id
  from public.zones z
  where z.is_active
    and public.haversine_km(p_lat, p_lng, z.center_lat, z.center_lng) <= z.radius_km
  order by public.haversine_km(p_lat, p_lng, z.center_lat, z.center_lng)
  limit 1;
$$;

-- Region for a point: from its zone, or by distance from central Beirut as a fallback.
create or replace function public.region_for(p_lat numeric, p_lng numeric)
returns text
language sql stable set search_path = public as $$
  select coalesce(
    (select z.region from public.zones z where z.id = public.zone_for(p_lat, p_lng)),
    case
      when public.haversine_km(p_lat, p_lng, 33.8886, 35.4955) <= 3.2 then 'BEIRUT'
      when public.haversine_km(p_lat, p_lng, 33.8886, 35.4955) <= 9   then 'GREATER_BEIRUT'
      else 'OUTSIDE'
    end
  );
$$;

-- ---------------------------------------------------------------------------
-- Pricing — single source of truth. The app previews this quote; the server
-- recomputes it on insert so prices can't be tampered with.
-- ---------------------------------------------------------------------------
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
  item_price_lbp    := round(greatest(coalesce(p_item_amount, 0), 0)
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

-- ---------------------------------------------------------------------------
-- New auth user → profile row
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_type text;
begin
  -- Account type chosen on the sign-up screen: client, driver or company (never admin).
  v_type := coalesce(nullif(m ->> 'account_type', ''), 'client');
  if v_type not in ('client', 'driver', 'company') then
    v_type := 'client';
  end if;

  -- Sign-in is email + password; the phone number is stored from the sign-up form.
  insert into public.profiles (id, full_name, email, phone_number, role, language)
  values (
    new.id,
    coalesce(m ->> 'full_name', m ->> 'contact_name', ''),
    new.email,
    coalesce(nullif(m ->> 'phone_number', ''), new.phone),
    v_type,
    case when m ->> 'language' = 'en' then 'en' else 'ar' end
  )
  on conflict (id) do nothing;

  if v_type = 'driver' then
    insert into public.drivers (id, vehicle_type, plate_number)
    values (
      new.id,
      case when m ->> 'vehicle_type' in ('motorcycle', 'car', 'van') then m ->> 'vehicle_type' else 'motorcycle' end,
      nullif(m ->> 'plate_number', '')
    )
    on conflict (id) do nothing;
  elsif v_type = 'company' then
    insert into public.merchants (id, business_name, contact_name, phone, email, address, lat, lng, zone_id)
    values (
      new.id,
      coalesce(nullif(m ->> 'business_name', ''), 'Business'),
      coalesce(nullif(m ->> 'contact_name', ''), coalesce(m ->> 'full_name', '')),
      coalesce(nullif(m ->> 'phone_number', ''), new.phone, ''),
      new.email,
      coalesce(nullif(m ->> 'address', ''), '—'),
      nullif(m ->> 'lat', '')::numeric,
      nullif(m ->> 'lng', '')::numeric,
      case when nullif(m ->> 'lat', '') is not null
           then public.zone_for((m ->> 'lat')::numeric, (m ->> 'lng')::numeric) end
    )
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users can edit their name/phone/language, never their own role.
create or replace function public.guard_profile_role()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and not public.is_service_role() and not public.is_admin() then
    raise exception 'Only admins can change roles';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

-- ---------------------------------------------------------------------------
-- Drivers: zone + heartbeat; drivers can't touch approval, blocks, wallet, rating.
-- ---------------------------------------------------------------------------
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
    if tg_op = 'INSERT'
       or new.current_lat is distinct from old.current_lat
       or new.current_lng is distinct from old.current_lng then
      new.last_seen_at := now();
    elsif not v_privileged then
      new.last_seen_at := old.last_seen_at;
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

create trigger drivers_before_write
  before insert or update on public.drivers
  for each row execute function public.drivers_before_write();

-- ---------------------------------------------------------------------------
-- Orders: server fills in all money fields on insert.
-- ---------------------------------------------------------------------------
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

  -- Every field needed to take the order is required (checked here, not only in the app).
  if nullif(trim(coalesce(new.pickup_address, '')), '') is null then raise exception 'MISSING_FIELD:pickup_address'; end if;
  if nullif(trim(coalesce(new.dropoff_address, '')), '') is null then raise exception 'MISSING_FIELD:dropoff_address'; end if;
  if nullif(trim(coalesce(new.package_notes, '')), '') is null then raise exception 'MISSING_FIELD:package_notes'; end if;
  if nullif(trim(coalesce(new.recipient_name, '')), '') is null then raise exception 'MISSING_FIELD:recipient_name'; end if;
  if length(regexp_replace(coalesce(new.recipient_phone, ''), '\D', '', 'g')) < 7 then raise exception 'MISSING_FIELD:recipient_phone'; end if;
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

create trigger orders_before_insert
  before insert on public.orders
  for each row execute function public.orders_before_insert();

-- total_lbp is a plain column (generated columns break realtime replica identity on PG 18).
create or replace function public.orders_compute_total()
returns trigger
language plpgsql as $$
begin
  -- total_lbp = what the end customer pays. For shop accounts the delivery fee is billed monthly instead.
  new.total_lbp := coalesce(new.item_price_lbp, 0) + coalesce(new.tip_lbp, 0)
                 + case when new.billing_mode = 'MERCHANT_ACCOUNT' then 0
                        else coalesce(new.delivery_fee_lbp, 0) - coalesce(new.discount_lbp, 0) end;
  return new;
end;
$$;

-- "zz_" so it runs after orders_before_insert (triggers fire alphabetically).
create trigger zz_orders_compute_total
  before insert or update on public.orders
  for each row execute function public.orders_compute_total();

-- ---------------------------------------------------------------------------
-- Dispatch helper (dispatch-order edge function, service role only).
-- Same-zone drivers first, then nearest. "Smart filtering":
--   • blocked / over-credit-limit drivers get nothing
--   • cash STORE_ORDERs only go to drivers with enough credit left to pay the store
-- ---------------------------------------------------------------------------
create or replace function public.driver_available_credit(p_driver public.drivers)
returns bigint
language sql stable as $$
  select p_driver.credit_limit_lbp + least(p_driver.wallet_balance_lbp, 0);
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
revoke all on function public.nearby_drivers(uuid, numeric) from public, anon, authenticated;
grant execute on function public.nearby_drivers(uuid, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- Wallet
-- ---------------------------------------------------------------------------
create or replace function public.apply_wallet_tx(
  p_driver_id uuid, p_order_id uuid, p_kind text, p_amount bigint,
  p_cash bigint default 0, p_electronic bigint default 0, p_note text default null
)
returns public.drivers
language plpgsql security definer set search_path = public as $$
declare
  v_driver public.drivers;
begin
  perform public.enter_trusted();
  insert into public.wallet_transactions (driver_id, order_id, kind, amount_lbp, cash_collected_lbp, electronic_lbp, note, created_by)
  values (p_driver_id, p_order_id, p_kind, p_amount, p_cash, p_electronic, p_note, auth.uid());

  update public.drivers set wallet_balance_lbp = wallet_balance_lbp + p_amount
   where id = p_driver_id returning * into v_driver;

  -- Credit limit: block when the driver owes SAREE3 as much as their limit…
  if -least(v_driver.wallet_balance_lbp, 0) >= v_driver.credit_limit_lbp and not v_driver.is_blocked then
    update public.drivers set is_blocked = true, block_reason = 'CREDIT_LIMIT', is_online = false
     where id = p_driver_id returning * into v_driver;
  -- …and unblock automatically once they settle below it.
  elsif v_driver.is_blocked and v_driver.block_reason = 'CREDIT_LIMIT'
        and -least(v_driver.wallet_balance_lbp, 0) < v_driver.credit_limit_lbp then
    update public.drivers set is_blocked = false, block_reason = null
     where id = p_driver_id returning * into v_driver;
  end if;
  return v_driver;
end;
$$;
revoke all on function public.apply_wallet_tx(uuid, uuid, text, bigint, bigint, bigint, text) from public, anon, authenticated;

-- On completion: what the driver is owed minus what they physically collected.
--   cash order    → driver keeps the cash, owes SAREE3 its 25% commission (plus any discount is credited back)
--   Whish / OMT   → SAREE3 got the money, owes the driver 75% fee + tip + store item cost
create or replace function public.settle_completed_order(p_order public.orders)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_entitled bigint;
  v_cash bigint;
  v_electronic bigint;
begin
  v_entitled := p_order.driver_payout_lbp + p_order.tip_lbp
              + case when p_order.service_type = 'STORE_ORDER' then p_order.item_price_lbp else 0 end;
  v_cash       := case when p_order.payment_method = 'CASH' then p_order.total_lbp else 0 end;
  v_electronic := case when p_order.payment_method <> 'CASH' then p_order.total_lbp else 0 end;

  perform public.apply_wallet_tx(
    p_order.driver_id, p_order.id, 'ORDER_SETTLEMENT', v_entitled - v_cash, v_cash, v_electronic,
    format('%s · %s', p_order.service_type, p_order.payment_method)
  );
end;
$$;
revoke all on function public.settle_completed_order(public.orders) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Order state machine RPCs
--   PENDING → ASSIGNED (accept, 30s window) → [arrived] → PICKED_UP (+proof) → COMPLETED (+proof)
-- ---------------------------------------------------------------------------
create or replace function public.accept_order(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_driver public.drivers;
begin
  select * into v_driver from public.drivers where id = auth.uid();
  if v_driver.id is null or not v_driver.is_approved or not v_driver.is_online then
    raise exception 'DRIVER_NOT_ONLINE';
  end if;
  if v_driver.is_blocked then
    raise exception 'DRIVER_BLOCKED';
  end if;
  if exists (select 1 from public.orders where driver_id = auth.uid() and status in ('ASSIGNED', 'PICKED_UP')) then
    raise exception 'FINISH_CURRENT_ORDER';
  end if;
  if not exists (
    select 1 from public.order_offers
    where order_id = p_order_id and driver_id = auth.uid() and response = 'SENT' and expires_at > now()
  ) then
    raise exception 'OFFER_EXPIRED';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if v_order.service_type = 'STORE_ORDER' and v_order.payment_method = 'CASH'
     and public.driver_available_credit(v_driver) < v_order.item_price_lbp then
    raise exception 'INSUFFICIENT_CREDIT';
  end if;

  update public.orders
     set driver_id = auth.uid(), status = 'ASSIGNED', assigned_at = now()
   where id = p_order_id and status = 'PENDING' and driver_id is null
  returning * into v_order;

  if v_order.id is null then
    raise exception 'ORDER_TAKEN';
  end if;

  update public.order_offers
     set response = case when driver_id = auth.uid() then 'ACCEPTED' else 'EXPIRED' end
   where order_id = p_order_id and response = 'SENT';

  return v_order;
end;
$$;

create or replace function public.decline_order(p_order_id uuid)
returns void
language sql security definer set search_path = public as $$
  update public.order_offers set response = 'DECLINED'
   where order_id = p_order_id and driver_id = auth.uid() and response = 'SENT';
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

create or replace function public.cancel_order(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  update public.orders
     set status = 'CANCELLED', cancelled_at = now()
   where id = p_order_id
     and (client_id = auth.uid() or public.is_admin())
     and status in ('PENDING', 'ASSIGNED')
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

-- Client attaches Whish/OMT receipt or transaction ID.
create or replace function public.submit_payment_proof(p_order_id uuid, p_reference text, p_receipt_path text)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  update public.orders
     set payment_reference    = coalesce(nullif(trim(p_reference), ''), payment_reference),
         payment_receipt_path = coalesce(p_receipt_path, payment_receipt_path),
         payment_status       = 'PENDING_VERIFICATION'
   where id = p_order_id and client_id = auth.uid()
     and payment_method in ('WHISH', 'OMT') and payment_status in ('UNPAID', 'REJECTED')
  returning * into v_order;
  if v_order.id is null then
    raise exception 'CANNOT_SUBMIT_PAYMENT';
  end if;
  return v_order;
end;
$$;

-- Rating (1–5) + optional tip, once, after completion.
create or replace function public.rate_order(p_order_id uuid, p_rating int, p_comment text, p_tip_lbp bigint default 0)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_driver public.drivers;
  s public.app_settings;
begin
  select * into s from public.app_settings where id = 1;
  perform public.enter_trusted();

  update public.orders
     set rating = p_rating, rating_comment = nullif(trim(p_comment), ''), rated_at = now(),
         tip_lbp = greatest(coalesce(p_tip_lbp, 0), 0)
   where id = p_order_id and client_id = auth.uid() and status = 'COMPLETED' and rating is null
  returning * into v_order;
  if v_order.id is null then
    raise exception 'CANNOT_RATE';
  end if;

  -- Electronic tips are collected by SAREE3 and credited to the driver's wallet.
  -- Cash tips go straight into the driver's hand, so they're only recorded.
  if v_order.tip_lbp > 0 then
    perform public.apply_wallet_tx(
      v_order.driver_id, v_order.id, 'TIP',
      case when v_order.payment_method = 'CASH' then 0 else v_order.tip_lbp end,
      case when v_order.payment_method = 'CASH' then v_order.tip_lbp else 0 end,
      case when v_order.payment_method = 'CASH' then 0 else v_order.tip_lbp end,
      'Tip'
    );
  end if;

  update public.drivers d
     set rating_count = sub.cnt, rating_avg = sub.avg
    from (select count(*)::int cnt, round(avg(rating)::numeric, 2) avg
            from public.orders where driver_id = v_order.driver_id and rating is not null) sub
   where d.id = v_order.driver_id
  returning d.* into v_driver;

  if v_driver.rating_count >= s.auto_block_min_ratings
     and v_driver.rating_avg < s.auto_block_min_rating and not v_driver.is_blocked then
    update public.drivers set is_blocked = true, block_reason = 'LOW_RATING', is_online = false
     where id = v_driver.id;
  end if;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin RPCs
-- ---------------------------------------------------------------------------
create or replace function public.admin_verify_payment(p_order_id uuid, p_approve boolean)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  update public.orders set payment_status = case when p_approve then 'PAID' else 'REJECTED' end
   where id = p_order_id and payment_method in ('WHISH', 'OMT')
  returning * into v_order;
  return v_order;
end;
$$;

create or replace function public.admin_record_settlement(p_driver_id uuid, p_amount_lbp bigint, p_note text)
returns public.drivers
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  -- positive amount = driver handed cash to SAREE3; negative = SAREE3 paid the driver
  return public.apply_wallet_tx(
    p_driver_id, null,
    case when p_amount_lbp >= 0 then 'SETTLEMENT_PAYMENT' else 'PAYOUT' end,
    p_amount_lbp, 0, 0, p_note
  );
end;
$$;

create or replace function public.admin_set_driver(
  p_driver_id uuid, p_approved boolean, p_blocked boolean, p_credit_limit_lbp bigint
)
returns public.drivers
language plpgsql security definer set search_path = public as $$
declare v_driver public.drivers;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  update public.drivers
     set is_approved      = coalesce(p_approved, is_approved),
         is_blocked       = coalesce(p_blocked, is_blocked),
         block_reason     = case
                              when p_blocked is true and not is_blocked then 'MANUAL'
                              when p_blocked is false then null
                              else block_reason
                            end,
         is_online        = case when coalesce(p_blocked, is_blocked) then false else is_online end,
         credit_limit_lbp = coalesce(p_credit_limit_lbp, credit_limit_lbp)
   where id = p_driver_id
  returning * into v_driver;
  if p_approved then
    update public.profiles set role = 'driver' where id = p_driver_id and role = 'client';
  end if;
  return v_driver;
end;
$$;

create or replace function public.admin_assign_order(p_order_id uuid, p_driver_id uuid)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare v_order public.orders;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  update public.orders set driver_id = p_driver_id, status = 'ASSIGNED', assigned_at = now()
   where id = p_order_id and status = 'PENDING'
  returning * into v_order;
  update public.order_offers set response = 'EXPIRED' where order_id = p_order_id and response = 'SENT';
  return v_order;
end;
$$;

create or replace function public.admin_override_fee(p_order_id uuid, p_fee_lbp bigint)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_share numeric;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  select driver_share_pct into v_share from public.app_settings where id = 1;
  update public.orders
     set delivery_fee_lbp  = p_fee_lbp,
         discount_lbp      = least(discount_lbp, p_fee_lbp),
         driver_payout_lbp = (round(p_fee_lbp * v_share / 100 / 5000) * 5000)::bigint,
         commission_lbp    = p_fee_lbp - (round(p_fee_lbp * v_share / 100 / 5000) * 5000)::bigint
   where id = p_order_id and status in ('PENDING', 'ASSIGNED', 'PICKED_UP')
  returning * into v_order;
  return v_order;
end;
$$;

-- Daily sales & commission report (Asia/Beirut days). RLS on orders applies (admins see all).
create or replace view public.daily_report
with (security_invoker = true) as
select
  (completed_at at time zone 'Asia/Beirut')::date                         as day,
  count(*)                                                                 as completed_orders,
  count(*) filter (where service_type = 'PICKUP_DROPOFF')                  as pickup_dropoff,
  count(*) filter (where service_type = 'STORE_ORDER')                     as store_orders,
  count(*) filter (where service_type = 'URGENT')                          as urgent_orders,
  coalesce(sum(delivery_fee_lbp), 0)                                       as gross_fees_lbp,
  coalesce(sum(discount_lbp), 0)                                           as discounts_lbp,
  coalesce(sum(commission_lbp - discount_lbp), 0)                          as net_commission_lbp,
  coalesce(sum(driver_payout_lbp), 0)                                      as driver_payouts_lbp,
  coalesce(sum(tip_lbp), 0)                                                as tips_lbp,
  coalesce(sum(total_lbp) filter (where payment_method = 'CASH'), 0)       as cash_collected_lbp,
  coalesce(sum(total_lbp) filter (where payment_method = 'WHISH'), 0)      as whish_lbp,
  coalesce(sum(total_lbp) filter (where payment_method = 'OMT'), 0)        as omt_lbp,
  round(avg(rating)::numeric, 2)                                           as avg_rating
from public.orders
where status = 'COMPLETED'
group by 1
order by 1 desc;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.zones               enable row level security;
alter table public.app_settings        enable row level security;
alter table public.drivers             enable row level security;
alter table public.promo_codes         enable row level security;
alter table public.orders              enable row level security;
alter table public.order_offers        enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.push_tokens         enable row level security;
alter table public.broadcasts          enable row level security;

-- profiles
create policy "profiles: read own or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles: counterpart on active order" on public.profiles
  for select using (
    exists (
      select 1 from public.orders o
      where o.status in ('ASSIGNED', 'PICKED_UP', 'COMPLETED')
        and ((o.client_id = auth.uid() and o.driver_id = profiles.id)
          or (o.driver_id = auth.uid() and o.client_id = profiles.id))
    )
  );
create policy "profiles: update own" on public.profiles
  for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- zones & settings: readable by signed-in users, editable by admins
create policy "zones: read" on public.zones for select to authenticated using (true);
create policy "zones: admin write" on public.zones for all using (public.is_admin()) with check (public.is_admin());
create policy "settings: read" on public.app_settings for select to authenticated using (true);
create policy "settings: admin write" on public.app_settings for update using (public.is_admin()) with check (public.is_admin());

-- promo codes: admins only (clients validate through quote_order)
create policy "promos: admin" on public.promo_codes for all using (public.is_admin()) with check (public.is_admin());

-- drivers
create policy "drivers: read own or admin" on public.drivers
  for select using (id = auth.uid() or public.is_admin());
create policy "drivers: client sees assigned driver" on public.drivers
  for select using (
    exists (
      select 1 from public.orders o
      where o.driver_id = drivers.id and o.client_id = auth.uid()
        and o.status in ('ASSIGNED', 'PICKED_UP')
    )
  );
create policy "drivers: apply" on public.drivers
  for insert with check (id = auth.uid());
create policy "drivers: update own or admin" on public.drivers
  for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- orders
create policy "orders: client reads own" on public.orders
  for select using (client_id = auth.uid());
create policy "orders: driver reads assigned" on public.orders
  for select using (driver_id = auth.uid());
create policy "orders: driver reads offered pending" on public.orders
  for select using (
    status = 'PENDING' and exists (
      select 1 from public.order_offers oo where oo.order_id = orders.id and oo.driver_id = auth.uid()
    )
  );
create policy "orders: admin all" on public.orders
  for all using (public.is_admin()) with check (public.is_admin());
create policy "orders: client creates" on public.orders
  for insert with check (client_id = auth.uid());
-- No direct UPDATE for clients/drivers: all changes go through the RPCs above.

-- offers, wallet, tokens, broadcasts
create policy "offers: driver reads own" on public.order_offers
  for select using (driver_id = auth.uid() or public.is_admin());
create policy "wallet: driver reads own" on public.wallet_transactions
  for select using (driver_id = auth.uid() or public.is_admin());
create policy "push: own tokens" on public.push_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "broadcasts: admin" on public.broadcasts
  for all using (public.is_admin()) with check (public.is_admin());

-- RPC grants
grant execute on function public.quote_order(text, numeric, numeric, numeric, numeric, numeric, text, text, uuid, timestamptz) to authenticated;
grant execute on function public.accept_order(uuid)                            to authenticated;
grant execute on function public.decline_order(uuid)                           to authenticated;
grant execute on function public.advance_order(uuid, text, text)               to authenticated;
grant execute on function public.cancel_order(uuid)                            to authenticated;
grant execute on function public.submit_payment_proof(uuid, text, text)        to authenticated;
grant execute on function public.rate_order(uuid, int, text, bigint)           to authenticated;
grant execute on function public.admin_verify_payment(uuid, boolean)           to authenticated;
grant execute on function public.admin_record_settlement(uuid, bigint, text)   to authenticated;
grant execute on function public.admin_set_driver(uuid, boolean, boolean, bigint) to authenticated;
grant execute on function public.admin_assign_order(uuid, uuid)                to authenticated;
grant execute on function public.admin_override_fee(uuid, bigint)              to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: payment receipts + proof-of-delivery photos/videos (private buckets)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false) on conflict do nothing;
insert into storage.buckets (id, name, public) values ('proofs', 'proofs', false) on conflict do nothing;

create policy "receipts: client uploads own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "receipts: owner or admin reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

create policy "proofs: assigned driver uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'proofs' and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(name))[1] and o.driver_id = auth.uid()
    )
  );
create policy "proofs: order parties or admin read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'proofs' and (
      public.is_admin() or exists (
        select 1 from public.orders o
        where o.id::text = (storage.foldername(name))[1]
          and (o.driver_id = auth.uid() or o.client_id = auth.uid())
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Realtime: live order status, driver GPS and incoming offers
-- ---------------------------------------------------------------------------
alter table public.orders       replica identity full;
alter table public.drivers      replica identity full;
alter table public.order_offers replica identity full;

alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.drivers;
alter publication supabase_realtime add table public.order_offers;
alter publication supabase_realtime add table public.profiles;
