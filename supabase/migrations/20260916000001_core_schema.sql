-- ============================================================================
-- SAREE3 · سريع — core schema
-- Point-to-point courier logistics: pick-up & drop-off, store/restaurant orders, urgent courier.
-- SAREE3 never sells items itself and does not transport passengers — it only moves items.
-- All money is stored in Lebanese Lira (LBP) as bigint.
-- Enum-like columns use CHECK constraints so they stay easy to edit.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  full_name     text not null default '',
  email         text,
  phone_number  text,
  role          text not null default 'client' check (role in ('client', 'driver', 'company', 'admin')),
  language      text not null default 'ar' check (language in ('ar', 'en')),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- zones — named areas (Hamra, Achrafieh, Jounieh…) used for pricing + dispatch
-- ---------------------------------------------------------------------------
create table public.zones (
  id              text primary key,                 -- slug, e.g. 'hamra'
  name_en         text not null,
  name_ar         text not null,
  region          text not null check (region in ('BEIRUT', 'GREATER_BEIRUT', 'OUTSIDE')),
  center_lat      numeric(9, 6) not null,
  center_lng      numeric(9, 6) not null,
  radius_km       numeric(5, 2) not null default 1.0,
  flat_price_lbp  bigint,                           -- optional admin override for trips to/from this zone
  is_active       boolean not null default true
);

-- ---------------------------------------------------------------------------
-- app_settings — single editable row (admin panel → Pricing & rules)
-- ---------------------------------------------------------------------------
create table public.app_settings (
  id                         int primary key default 1 check (id = 1),
  -- pricing
  beirut_flat_lbp            bigint  not null default 300000,   -- inside Beirut zone
  greater_beirut_flat_lbp    bigint  not null default 450000,   -- Dahieh, Sin el Fil, Hazmieh…
  outside_base_lbp           bigint  not null default 300000,   -- base for trips leaving Greater Beirut
  outside_free_km            numeric not null default 5,        -- km included in the base
  per_km_near_lbp            bigint  not null default 20000,    -- next 30 km
  near_km_band               numeric not null default 30,
  per_km_far_lbp             bigint  not null default 15000,    -- every km after that
  road_factor                numeric not null default 1.3,      -- straight line → road distance
  urgent_surcharge_lbp       bigint  not null default 200000,   -- "مستعجل جداً" / Emergency courier extra
  store_order_surcharge_lbp  bigint  not null default 0,        -- extra for "buy it for me" orders
  night_surcharge_pct        numeric not null default 0,        -- e.g. 20 → +20% from 00:00 to 06:00
  round_to_lbp               bigint  not null default 50000,
  usd_rate_lbp               bigint  not null default 89500,
  second_order_free          boolean not null default true,     -- launch offer: 2nd order's delivery fee is free
  -- drivers & risk
  driver_share_pct           numeric not null default 75,       -- 75% driver / 25% SAREE3
  default_credit_limit_lbp   bigint  not null default 8950000,  -- ≈ $100
  offer_timeout_seconds      int     not null default 30,
  auto_block_min_rating      numeric not null default 3.5,
  auto_block_min_ratings     int     not null default 10,
  require_proof_of_delivery  boolean not null default true,
  -- payments & support
  whish_number               text    not null default '81865658',
  omt_number                 text    not null default '81865658',
  support_whatsapp           text    not null default '96181865658',
  updated_at                 timestamptz not null default now()
);
insert into public.app_settings (id) values (1);

-- ---------------------------------------------------------------------------
-- drivers
-- ---------------------------------------------------------------------------
create table public.drivers (
  id                  uuid primary key references public.profiles (id) on delete cascade,
  vehicle_type        text not null default 'motorcycle' check (vehicle_type in ('motorcycle', 'car', 'van')),
  plate_number        text,
  is_online           boolean not null default false,
  is_approved         boolean not null default false,     -- admin approves before first dispatch
  is_blocked          boolean not null default false,
  block_reason        text check (block_reason in ('CREDIT_LIMIT', 'LOW_RATING', 'MANUAL')),
  current_lat         numeric(9, 6),
  current_lng         numeric(9, 6),
  heading             numeric(5, 1),
  current_zone_id     text references public.zones (id),
  last_seen_at        timestamptz,
  -- wallet: positive = SAREE3 owes the driver, negative = driver owes SAREE3
  wallet_balance_lbp  bigint not null default 0,
  credit_limit_lbp    bigint not null default 8950000,
  rating_avg          numeric(3, 2),
  rating_count        int not null default 0,
  -- documents uploaded at sign-up (storage: driver-docs/<driver id>/…)
  id_document_path          text,
  license_path              text,
  vehicle_registration_path text
);
create index drivers_online_zone_idx on public.drivers (is_online, current_zone_id);

-- ---------------------------------------------------------------------------
-- merchants — restaurants, snack shops and companies with a monthly account
-- ---------------------------------------------------------------------------
create table public.merchants (
  id                         uuid primary key references public.profiles (id) on delete cascade,
  business_name              text not null,
  contact_name               text not null,
  phone                      text not null,
  email                      text,                 -- official email for invoices & monthly statements
  address                    text not null,
  lat                        numeric(9, 6),
  lng                        numeric(9, 6),
  zone_id                    text references public.zones (id),
  is_approved                boolean not null default false,
  delivery_fee_override_lbp  bigint,                -- optional negotiated flat fee per delivery
  created_at                 timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- promo_codes
-- ---------------------------------------------------------------------------
create table public.promo_codes (
  code            text primary key,                  -- stored upper-case
  description     text,
  discount_type   text not null check (discount_type in ('PERCENT', 'FIXED')),
  discount_value  bigint not null check (discount_value > 0),  -- % or LBP
  max_uses        int,
  used_count      int not null default 0,
  per_user_limit  int not null default 1,
  valid_until     timestamptz,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- orders
-- ---------------------------------------------------------------------------
create table public.orders (
  id                    uuid primary key default gen_random_uuid(),
  client_id             uuid not null references public.profiles (id) on delete cascade,
  merchant_id           uuid references public.merchants (id) on delete set null,   -- sender shop / company
  billing_mode          text not null default 'CUSTOMER'
                        check (billing_mode in ('CUSTOMER', 'MERCHANT_ACCOUNT')),     -- MERCHANT_ACCOUNT: fee goes on the monthly statement
  logged_by_driver      boolean not null default false,
  driver_id             uuid references public.drivers (id) on delete set null,
  service_type          text not null default 'PICKUP_DROPOFF'
                        check (service_type in ('PICKUP_DROPOFF', 'STORE_ORDER', 'URGENT')),

  pickup_address        text not null,
  pickup_lat            numeric(9, 6) not null,
  pickup_lng            numeric(9, 6) not null,
  dropoff_address       text not null,
  dropoff_lat           numeric(9, 6) not null,
  dropoff_lng           numeric(9, 6) not null,
  pickup_zone_id        text references public.zones (id),
  dropoff_zone_id       text references public.zones (id),

  package_notes         text,                        -- what to pick up / what to buy
  store_name            text,                        -- STORE_ORDER only
  recipient_name        text,
  recipient_phone       text,

  -- money (LBP)
  distance_km           numeric(7, 2),
  item_price_amount     numeric(14, 2) not null default 0,  -- goods value as the customer typed it
  item_currency         text not null default 'LBP' check (item_currency in ('LBP', 'USD')),
  item_price_lbp        bigint not null default 0,   -- goods value in LBP: paid to the store, or collected from the recipient
  delivery_fee_lbp      bigint,
  discount_lbp          bigint not null default 0,
  discount_reason       text,                        -- 'PROMO' | 'SECOND_ORDER_FREE'
  promo_code            text references public.promo_codes (code),
  tip_lbp               bigint not null default 0,
  total_lbp             bigint not null default 0,   -- item + fee − discount + tip (kept by trigger)
  commission_lbp        bigint,                      -- SAREE3 share of the delivery fee
  driver_payout_lbp     bigint,                      -- driver share of the delivery fee

  -- payment
  payment_method        text not null default 'CASH' check (payment_method in ('CASH', 'WHISH', 'OMT')),
  payment_status        text not null default 'UNPAID'
                        check (payment_status in ('UNPAID', 'PENDING_VERIFICATION', 'PAID', 'REJECTED')),
  payer_wallet_phone    text,                        -- Whish / OMT number SAREE3 requests the payment from
  payment_reference     text,                        -- Whish / OMT transaction ID
  payment_receipt_path  text,                        -- storage: receipts/<client_id>/<file>

  -- lifecycle
  status                text not null default 'PENDING'
                        check (status in ('PENDING', 'ASSIGNED', 'PICKED_UP', 'COMPLETED', 'CANCELLED')),
  dispatch_round        int not null default 0,
  assigned_at           timestamptz,
  arrived_at            timestamptz,
  picked_up_at          timestamptz,
  completed_at          timestamptz,
  cancelled_at          timestamptz,
  pickup_proof_path     text,                        -- storage: proofs/<order_id>/pickup.*
  dropoff_proof_path    text,                        -- storage: proofs/<order_id>/dropoff.*

  -- feedback
  rating                int check (rating between 1 and 5),
  rating_comment        text,
  rated_at              timestamptz,

  created_at            timestamptz not null default now()
);
create index orders_status_idx on public.orders (status, created_at desc);
create index orders_client_idx on public.orders (client_id, created_at desc);
create index orders_driver_idx on public.orders (driver_id, created_at desc);

-- ---------------------------------------------------------------------------
-- order_offers — which drivers were pinged for which order (30-second window)
-- ---------------------------------------------------------------------------
create table public.order_offers (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references public.orders (id) on delete cascade,
  driver_id    uuid not null references public.drivers (id) on delete cascade,
  distance_km  numeric(7, 2),
  same_zone    boolean not null default false,
  round        int not null default 0,
  response     text not null default 'SENT' check (response in ('SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '30 seconds',
  unique (order_id, driver_id)
);
create index order_offers_driver_idx on public.order_offers (driver_id, created_at desc);

-- ---------------------------------------------------------------------------
-- wallet_transactions — driver ledger for daily cash settlement
--   amount_lbp > 0 : SAREE3 owes the driver    amount_lbp < 0 : driver owes SAREE3
-- ---------------------------------------------------------------------------
create table public.wallet_transactions (
  id                   bigint generated always as identity primary key,
  driver_id            uuid not null references public.drivers (id) on delete cascade,
  order_id             uuid references public.orders (id) on delete set null,
  kind                 text not null check (kind in ('ORDER_SETTLEMENT', 'TIP', 'SETTLEMENT_PAYMENT', 'PAYOUT', 'ADJUSTMENT')),
  amount_lbp           bigint not null,
  cash_collected_lbp   bigint not null default 0,    -- cash the driver physically received
  electronic_lbp       bigint not null default 0,    -- paid to SAREE3 via Whish / OMT
  note                 text,
  created_by           uuid references public.profiles (id),
  created_at           timestamptz not null default now()
);
create index wallet_tx_driver_idx on public.wallet_transactions (driver_id, created_at desc);

-- ---------------------------------------------------------------------------
-- push_tokens + promo broadcasts
-- ---------------------------------------------------------------------------
create table public.push_tokens (
  token       text primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  platform    text,
  updated_at  timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);

create table public.broadcasts (
  id          bigint generated always as identity primary key,
  audience    text not null default 'CLIENTS' check (audience in ('ALL', 'CLIENTS', 'DRIVERS')),
  title_ar    text not null,
  body_ar     text not null,
  title_en    text,
  body_en     text,
  sent_count  int,
  created_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);
