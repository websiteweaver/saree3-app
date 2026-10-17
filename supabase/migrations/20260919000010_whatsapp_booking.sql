-- =============================================================================
-- 0010 · Book on WhatsApp — for people who don't use apps, prefer to chat,
--        or send voice notes. The agent on 81865658 quotes with the SAME prices
--        as the app (quote_order), then books the order after the customer confirms.
--
--   • wa_messages keeps the pin of a shared location and the agent's triage
--     (intent, extracted places, distance, fare) in meta.
--   • A WhatsApp customer without an account gets a guest client account
--     (created by wa-webhook), so their orders work like app orders.
--   • wa_quotes locks the price the customer saw; wa_book only books a quote
--     that belongs to that WhatsApp number, is under 30 minutes old, and was not used.
--   • business_leads: companies asking for volume / monthly accounts.
-- =============================================================================

alter table public.wa_messages
  add column lat  numeric(9, 6),       -- location pin the person shared
  add column lng  numeric(9, 6),
  add column meta jsonb;               -- agent triage: intent, entities, distance_km, fare_lbp

alter table public.orders
  add column booked_via        text not null default 'app' check (booked_via in ('app', 'whatsapp')),
  add column booked_contact_id bigint references public.contacts (id) on delete set null;
create index orders_booked_contact_idx on public.orders (booked_contact_id) where booked_contact_id is not null;

-- Only the WhatsApp agent (service role) can mark an order as booked on WhatsApp,
-- otherwise an app user could make SAREE3 message any number about their order.
create or replace function public.orders_booking_source()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() then
    new.booked_via := 'app';
    new.booked_contact_id := null;
  end if;
  return new;
end;
$$;
create trigger aa_orders_booking_source
  before insert on public.orders
  for each row execute function public.orders_booking_source();

-- ---------------------------------------------------------------------------
-- wa_quotes — the price shown on WhatsApp, locked for 30 minutes
-- ---------------------------------------------------------------------------
create table public.wa_quotes (
  id                   bigint generated always as identity primary key,
  contact_id           bigint not null references public.contacts (id) on delete cascade,
  client_id            uuid references public.profiles (id) on delete set null,
  service_type         text not null check (service_type in ('PICKUP_DROPOFF', 'STORE_ORDER', 'URGENT')),
  pickup_address       text not null,
  pickup_lat           numeric(9, 6) not null,
  pickup_lng           numeric(9, 6) not null,
  pickup_exact         boolean not null,          -- true = the customer shared a pin
  dropoff_address      text not null,
  dropoff_lat          numeric(9, 6) not null,
  dropoff_lng          numeric(9, 6) not null,
  dropoff_exact        boolean not null,
  item_amount          numeric(14, 2) not null default 0,
  item_currency        text not null default 'LBP' check (item_currency in ('LBP', 'USD')),
  delivery_fee_lbp     bigint not null,
  discount_lbp         bigint not null default 0,
  item_price_lbp       bigint not null default 0,
  total_lbp            bigint not null,
  total_usd            numeric,
  distance_km          numeric,
  pickup_region        text,
  dropoff_region       text,
  captains_nearby      int not null default 0,
  nearest_captain_km   numeric,
  eta_minutes          int,                       -- rough time for the nearest captain to reach pickup
  order_id             uuid references public.orders (id) on delete set null,
  created_at           timestamptz not null default now(),
  expires_at           timestamptz not null default now() + interval '30 minutes'
);
create index wa_quotes_contact_idx on public.wa_quotes (contact_id, created_at desc);

alter table public.wa_quotes enable row level security;
create policy "wa_quotes: admin" on public.wa_quotes for select using (public.is_admin());

-- ---------------------------------------------------------------------------
-- business_leads — companies that want volume, priority dispatch or monthly invoicing
-- ---------------------------------------------------------------------------
create table public.business_leads (
  id              bigint generated always as identity primary key,
  contact_id      bigint references public.contacts (id) on delete set null,
  company_name    text not null,
  contact_person  text,
  business_type   text,           -- restaurant, pharmacy, online shop…
  volume          text,           -- "20 a day", "100 a week"
  pattern         text,           -- pickup → drop-off pattern, areas, multi-stop
  notes           text,
  status          text not null default 'NEW' check (status in ('NEW', 'CONTACTED', 'WON', 'LOST')),
  created_at      timestamptz not null default now()
);
alter table public.business_leads enable row level security;
create policy "business_leads: admin" on public.business_leads
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- place → coordinates: a pin the customer shared, or the centre of a known area
-- p = {"pin_message_id": 123} or {"zone_id": "hamra"}, plus optional "details" (building, floor, landmark)
-- ---------------------------------------------------------------------------
create or replace function public.wa_place(p_contact_id bigint, p jsonb, p_which text)
returns table (address text, lat numeric, lng numeric, exact boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_details text := nullif(trim(coalesce(p ->> 'details', '')), '');
  m public.wa_messages;
  z public.zones;
begin
  if nullif(p ->> 'pin_message_id', '') is not null then
    select w.* into m from public.wa_messages w
     where w.id = (p ->> 'pin_message_id')::bigint and w.contact_id = p_contact_id and w.direction = 'in' and w.lat is not null;
    if m.id is null then raise exception 'PIN_NOT_FOUND:%', p_which; end if;
    address := coalesce(v_details || ' · ', '') || coalesce(nullif(m.body, '📍'), '📍 pin');
    lat := m.lat; lng := m.lng; exact := true;
  elsif nullif(p ->> 'zone_id', '') is not null then
    select zz.* into z from public.zones zz where zz.id = p ->> 'zone_id' and zz.is_active;
    if z.id is null then raise exception 'AREA_NOT_FOUND:%', p_which; end if;
    address := coalesce(v_details || ' · ', '') || z.name_en || ' / ' || z.name_ar;
    lat := z.center_lat; lng := z.center_lng; exact := false;
  else
    raise exception 'PLACE_NEEDED:%', p_which;
  end if;
  return next;
end;
$$;

-- ---------------------------------------------------------------------------
-- wa_quote — same price as the app + captains online near the pickup
-- ---------------------------------------------------------------------------
create or replace function public.wa_quote(
  p_contact_id    bigint,
  p_client_id     uuid,
  p_service_type  text,
  p_pickup        jsonb,
  p_dropoff       jsonb,
  p_item_amount   numeric default 0,
  p_item_currency text default 'LBP'
)
returns public.wa_quotes
language plpgsql security definer set search_path = public as $$
declare
  s  public.app_settings;
  pu record;
  dr record;
  q  record;
  v_row public.wa_quotes;
  v_near int;
  v_km numeric;
begin
  if p_service_type not in ('PICKUP_DROPOFF', 'STORE_ORDER', 'URGENT') then raise exception 'BAD_SERVICE'; end if;
  select * into s from public.app_settings where id = 1;
  select * into pu from public.wa_place(p_contact_id, p_pickup, 'pickup');
  select * into dr from public.wa_place(p_contact_id, p_dropoff, 'dropoff');

  select * into q from public.quote_order(
    p_service_type, pu.lat, pu.lng, dr.lat, dr.lng,
    case when p_service_type = 'URGENT' then 0 else greatest(coalesce(p_item_amount, 0), 0) end,
    case when p_item_currency = 'USD' then 'USD' else 'LBP' end,
    null, p_client_id, now()
  );

  select count(*), min(k) into v_near, v_km
    from (
      select public.haversine_km(pu.lat, pu.lng, d.current_lat, d.current_lng) k
        from public.drivers d
       where d.is_online and d.is_approved and not d.is_blocked
         and d.current_lat is not null and d.last_seen_at > now() - interval '3 minutes'
         and public.driver_available_credit(d) > 0
         and (p_service_type <> 'URGENT' or d.vehicle_type = 'motorcycle')
    ) x
   where k <= 8;

  insert into public.wa_quotes (
    contact_id, client_id, service_type,
    pickup_address, pickup_lat, pickup_lng, pickup_exact,
    dropoff_address, dropoff_lat, dropoff_lng, dropoff_exact,
    item_amount, item_currency, delivery_fee_lbp, discount_lbp, item_price_lbp, total_lbp, total_usd,
    distance_km, pickup_region, dropoff_region, captains_nearby, nearest_captain_km, eta_minutes
  ) values (
    p_contact_id, p_client_id, p_service_type,
    pu.address, pu.lat, pu.lng, pu.exact,
    dr.address, dr.lat, dr.lng, dr.exact,
    case when p_service_type = 'URGENT' then 0 else greatest(coalesce(p_item_amount, 0), 0) end,
    case when p_item_currency = 'USD' then 'USD' else 'LBP' end,
    q.delivery_fee_lbp, q.discount_lbp, q.item_price_lbp, q.total_lbp, q.total_usd,
    q.distance_km, q.pickup_region, q.dropoff_region, coalesce(v_near, 0), round(v_km, 1),
    -- ~25 km/h in city traffic + 4 minutes to get going, rounded up to 5 minutes
    case when v_km is null then null
         else greatest(5, ceil((v_km * s.road_factor / 25 * 60 + 4) / 5) * 5)::int end
  ) returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- wa_book — turns a confirmed quote into a real order (dispatch starts right away)
-- p_details: package_notes, store_name, recipient_name, recipient_phone,
--            payment_method (CASH | WHISH | OMT), payer_wallet_phone
-- ---------------------------------------------------------------------------
create or replace function public.wa_book(p_contact_id bigint, p_quote_id bigint, p_details jsonb)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  qt public.wa_quotes;
  c  public.contacts;
  v_role text;
  v_pay text := upper(coalesce(nullif(p_details ->> 'payment_method', ''), 'CASH'));
  v_order public.orders;
begin
  select * into qt from public.wa_quotes where id = p_quote_id and contact_id = p_contact_id for update;
  if qt.id is null then raise exception 'QUOTE_NOT_FOUND'; end if;
  if qt.order_id is not null then raise exception 'QUOTE_ALREADY_BOOKED'; end if;
  if qt.expires_at < now() then raise exception 'QUOTE_EXPIRED'; end if;
  if qt.client_id is null then raise exception 'NO_ACCOUNT'; end if;

  select role into v_role from public.profiles where id = qt.client_id;
  if v_role is null or v_role not in ('client', 'company') then raise exception 'NOT_A_CUSTOMER'; end if;

  -- Outside Greater Beirut the price is by distance, so the exact spot is needed.
  if (qt.pickup_region = 'OUTSIDE' and not qt.pickup_exact) or (qt.dropoff_region = 'OUTSIDE' and not qt.dropoff_exact) then
    raise exception 'PIN_REQUIRED';
  end if;

  -- No more than 3 open WhatsApp orders per number (stops fake bookings sending captains around).
  if (select count(*) from public.orders
       where booked_contact_id = p_contact_id and status in ('PENDING', 'ASSIGNED', 'PICKED_UP')) >= 3 then
    raise exception 'TOO_MANY_OPEN_ORDERS';
  end if;

  if v_pay not in ('CASH', 'WHISH', 'OMT') then v_pay := 'CASH'; end if;
  select * into c from public.contacts where id = p_contact_id;

  insert into public.orders (
    client_id, service_type,
    pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng,
    package_notes, store_name, recipient_name, recipient_phone,
    item_price_amount, item_currency, payment_method, payer_wallet_phone,
    booked_via, booked_contact_id
  ) values (
    qt.client_id, qt.service_type,
    qt.pickup_address, qt.pickup_lat, qt.pickup_lng, qt.dropoff_address, qt.dropoff_lat, qt.dropoff_lng,
    nullif(trim(coalesce(p_details ->> 'package_notes', '')), ''),
    nullif(trim(coalesce(p_details ->> 'store_name', '')), ''),
    nullif(trim(coalesce(p_details ->> 'recipient_name', '')), ''),
    nullif(trim(coalesce(p_details ->> 'recipient_phone', '')), ''),
    qt.item_amount, qt.item_currency, v_pay,
    case when v_pay = 'CASH' then null
         else coalesce(nullif(p_details ->> 'payer_wallet_phone', ''), c.phone) end,
    'whatsapp', p_contact_id
  ) returning * into v_order;

  update public.wa_quotes set order_id = v_order.id where id = qt.id;
  return v_order;
end;
$$;

revoke all on function public.wa_place(bigint, jsonb, text) from public, anon, authenticated;
revoke all on function public.wa_quote(bigint, uuid, text, jsonb, jsonb, numeric, text) from public, anon, authenticated;
revoke all on function public.wa_book(bigint, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.wa_quote(bigint, uuid, text, jsonb, jsonb, numeric, text) to service_role;
grant execute on function public.wa_book(bigint, bigint, jsonb) to service_role;
