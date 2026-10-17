-- =============================================================================
-- 0007 · WhatsApp agent, recipient notifications, contacts & consent,
--        private phone numbers, captain ↔ recipient relay, public tracking
--
-- Numbers (all editable in Admin → Pricing & settings):
--   81865658  THE SAREE3 number for everything: WhatsApp agent (Cloud API), order updates,
--             AI replies, offers, social media, Whish / OMT payments, in-app WhatsApp button
--   70358880  a real person: customer & recipient support (the agent hands people over here)
--   76358880  a real person: dispatch line for captains and shops
--
-- Drivers never see a phone number. The recipient's number is moved to
-- order_private on insert (readable by the sender, the shop and admins only),
-- and captains talk to recipients through order_messages, which the
-- order-chat function relays over WhatsApp.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- settings
-- ---------------------------------------------------------------------------
alter table public.app_settings
  add column main_phone                text    not null default '96181865658',
  add column wa_agent_number           text    not null default '96181865658',
  add column human_support_whatsapp    text    not null default '96170358880',   -- customers & recipients
  add column dispatch_whatsapp         text    not null default '96176358880',   -- captains & shops
  add column wa_notify_recipients      boolean not null default true,
  add column wa_daily_marketing_limit  int     not null default 250,   -- Meta starts new portfolios at 250 people / 24 h
  add column tracking_base_url         text    not null default 'https://saree3.netlify.app/track.html',
  add column app_download_url          text    not null default 'https://saree3.netlify.app';

-- support_whatsapp stays 96181865658: the in-app WhatsApp button opens the agent, which hands over to a person.

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------
-- Lebanese numbers → WhatsApp id format 961XXXXXXXX (no plus). 03 123 456 → 9613123456.
create or replace function public.normalize_lb_phone(p text)
returns text
language sql immutable as $$
  select case
    when d is null or length(d) < 7 then null
    when d like '961%' and length(d) >= 10 then d
    when d like '0%' then '961' || substr(d, 2)
    else '961' || d
  end
  from (select nullif(regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^00', ''), '') as d) x
$$;

create or replace function public.mask_phone(p text)
returns text
language sql immutable as $$
  select case when coalesce(p, '') = '' then null
              else '•••• ' || right(regexp_replace(p, '\D', '', 'g'), 3) end
$$;

-- ---------------------------------------------------------------------------
-- contacts — everyone SAREE3 talks to on WhatsApp, with their consent state
-- ---------------------------------------------------------------------------
create table public.contacts (
  id                       bigint generated always as identity primary key,
  phone                    text not null unique,            -- 961XXXXXXXX
  name                     text,
  language                 text not null default 'ar' check (language in ('ar', 'en')),
  source                   text not null default 'recipient'
                           check (source in ('recipient', 'client', 'merchant', 'driver', 'whatsapp')),
  profile_id               uuid references public.profiles (id) on delete set null,
  -- offers & promotions: only with an explicit yes (button, keyword, or app toggle)
  marketing_opt_in         boolean not null default false,
  marketing_opt_in_at      timestamptz,
  marketing_opt_in_source  text,                            -- 'button' | 'keyword' | 'agent' | 'app'
  offer_asked_at           timestamptz,                     -- last time we asked (never nag)
  -- STOP: no business-initiated WhatsApp at all
  opted_out_at             timestamptz,
  -- conversation state
  last_inbound_at          timestamptz,                     -- opens WhatsApp's 24-hour service window
  needs_human              boolean not null default false,
  bot_paused_until         timestamptz,                     -- a human took over the chat
  orders_received          int not null default 0,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index contacts_marketing_idx on public.contacts (marketing_opt_in) where opted_out_at is null;
create index contacts_profile_idx on public.contacts (profile_id);

-- ---------------------------------------------------------------------------
-- wa_messages — log of every WhatsApp message in and out
-- ---------------------------------------------------------------------------
create table public.wa_messages (
  id             bigint generated always as identity primary key,
  contact_id     bigint references public.contacts (id) on delete cascade,
  direction      text not null check (direction in ('in', 'out')),
  author         text not null default 'system' check (author in ('contact', 'agent', 'system', 'admin', 'driver')),
  kind           text not null default 'text',              -- text | template | interactive | button | location | media
  category       text,                                      -- utility | marketing | service
  template       text,
  body           text,
  order_id       uuid references public.orders (id) on delete set null,
  broadcast_id   bigint references public.broadcasts (id) on delete set null,
  wa_message_id  text unique,
  status         text,                                      -- sent | delivered | read | failed
  error          text,
  created_at     timestamptz not null default now()
);
create index wa_messages_contact_idx on public.wa_messages (contact_id, created_at desc);
create index wa_messages_marketing_idx on public.wa_messages (created_at) where category = 'marketing';

-- ---------------------------------------------------------------------------
-- order_private — phone numbers drivers must never see
-- ---------------------------------------------------------------------------
create table public.order_private (
  order_id              uuid primary key
                        references public.orders (id) on delete cascade deferrable initially deferred,
  recipient_phone       text,            -- normalized 961…
  recipient_contact_id  bigint references public.contacts (id) on delete set null,
  payer_wallet_phone    text,            -- Whish / OMT number admins request the payment from
  recipient_shared_lat  numeric(9, 6),   -- pin the recipient sent on WhatsApp
  recipient_shared_lng  numeric(9, 6),
  created_at            timestamptz not null default now()
);
create index order_private_contact_idx on public.order_private (recipient_contact_id);

alter table public.orders
  add column tracking_token         uuid not null default gen_random_uuid(),
  add column recipient_notified_at  timestamptz;
create unique index orders_tracking_token_idx on public.orders (tracking_token);

-- Runs after validation (orders_before_insert) and totals (zz_orders_compute_total):
-- saves the real numbers privately, registers the recipient, masks the order row.
create or replace function public.orders_private_before_insert()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_phone   text := public.normalize_lb_phone(new.recipient_phone);
  v_contact bigint;
begin
  if v_phone is not null then
    insert into public.contacts (phone, name, source, orders_received)
    values (v_phone, nullif(trim(coalesce(new.recipient_name, '')), ''), 'recipient', 1)
    on conflict (phone) do update
      set name = coalesce(public.contacts.name, excluded.name),
          orders_received = public.contacts.orders_received + 1,
          updated_at = now()
    returning id into v_contact;
  end if;

  insert into public.order_private (order_id, recipient_phone, recipient_contact_id, payer_wallet_phone)
  values (new.id, coalesce(v_phone, nullif(new.recipient_phone, '')), v_contact, nullif(new.payer_wallet_phone, ''));

  new.recipient_phone    := public.mask_phone(new.recipient_phone);
  new.payer_wallet_phone := public.mask_phone(new.payer_wallet_phone);
  return new;
end;
$$;

create trigger zz_orders_private
  before insert on public.orders
  for each row execute function public.orders_private_before_insert();

-- Masks numbers already stored before this migration.
insert into public.order_private (order_id, recipient_phone, payer_wallet_phone)
select id, public.normalize_lb_phone(recipient_phone), payer_wallet_phone from public.orders
on conflict (order_id) do nothing;
update public.orders
   set recipient_phone = public.mask_phone(recipient_phone),
       payer_wallet_phone = public.mask_phone(payer_wallet_phone)
 where recipient_phone !~ '^••••' or payer_wallet_phone !~ '^••••';

-- ---------------------------------------------------------------------------
-- profiles: clients can say yes to offers on WhatsApp from the app
-- ---------------------------------------------------------------------------
alter table public.profiles add column whatsapp_offers boolean not null default false;

create or replace function public.profiles_sync_contact()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_phone   text := public.normalize_lb_phone(new.phone_number);
  v_changed boolean := false;
begin
  if v_phone is null then return null; end if;
  if tg_op = 'UPDATE' then
    v_changed := new.whatsapp_offers is distinct from old.whatsapp_offers;
  end if;
  insert into public.contacts (phone, name, language, source, profile_id,
                               marketing_opt_in, marketing_opt_in_at, marketing_opt_in_source)
  values (v_phone, nullif(new.full_name, ''), new.language,
          case new.role when 'company' then 'merchant' when 'driver' then 'driver' else 'client' end, new.id,
          new.whatsapp_offers, case when new.whatsapp_offers then now() end,
          case when new.whatsapp_offers then 'app' end)
  on conflict (phone) do update
    set profile_id = excluded.profile_id,
        name = coalesce(excluded.name, public.contacts.name),
        language = excluded.language,
        marketing_opt_in = case
          when v_changed then new.whatsapp_offers
          else public.contacts.marketing_opt_in or new.whatsapp_offers end,
        marketing_opt_in_at = case
          when new.whatsapp_offers and not public.contacts.marketing_opt_in then now()
          else public.contacts.marketing_opt_in_at end,
        marketing_opt_in_source = case
          when new.whatsapp_offers and not public.contacts.marketing_opt_in then 'app'
          else public.contacts.marketing_opt_in_source end,
        opted_out_at = case when new.whatsapp_offers then null else public.contacts.opted_out_at end,
        updated_at = now();
  return null;
end;
$$;

create trigger zz_profiles_sync_contact
  after insert or update of phone_number, full_name, language, whatsapp_offers on public.profiles
  for each row execute function public.profiles_sync_contact();

-- Drivers no longer read client profiles (that exposed phone numbers).
drop policy if exists "profiles: counterpart on active order" on public.profiles;

-- First names only, for whoever is part of the order.
create or replace function public.order_people(p_order_id uuid)
returns table (client_name text, driver_name text, driver_rating numeric, vehicle_type text, plate_number text, shop_name text)
language sql stable security definer set search_path = public as $$
  select nullif(split_part(coalesce(cp.full_name, ''), ' ', 1), ''),
         nullif(split_part(coalesce(dp.full_name, ''), ' ', 1), ''),
         d.rating_avg, d.vehicle_type, d.plate_number, m.business_name
    from public.orders o
    left join public.profiles cp on cp.id = o.client_id
    left join public.profiles dp on dp.id = o.driver_id
    left join public.drivers d on d.id = o.driver_id
    left join public.merchants m on m.id = o.merchant_id
   where o.id = p_order_id
     and (o.client_id = auth.uid() or o.driver_id = auth.uid() or o.merchant_id = auth.uid() or public.is_admin())
$$;
grant execute on function public.order_people(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- order_messages — captain ↔ recipient (via WhatsApp) ↔ sender (in app)
-- ---------------------------------------------------------------------------
create table public.order_messages (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders (id) on delete cascade,
  sender      text not null check (sender in ('driver', 'recipient', 'client', 'system', 'admin')),
  sender_id   uuid references public.profiles (id) on delete set null,
  body        text not null check (length(body) between 1 and 1000),
  quick_key   text,                                   -- ARRIVED_DROPOFF | CANT_FIND | LATE | NO_ANSWER | LOCATION
  shared_lat  numeric(9, 6),
  shared_lng  numeric(9, 6),
  wa_status   text,                                   -- WhatsApp delivery of a captain message
  created_at  timestamptz not null default now()
);
create index order_messages_order_idx on public.order_messages (order_id, created_at);

create or replace function public.send_order_message(p_order_id uuid, p_body text, p_quick_key text default null)
returns public.order_messages
language plpgsql security definer set search_path = public as $$
declare
  o      public.orders;
  v_from text;
  v_row  public.order_messages;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then raise exception 'NOT_FOUND'; end if;

  if o.driver_id = auth.uid() then
    v_from := 'driver';
    if o.status not in ('ASSIGNED', 'PICKED_UP') then raise exception 'ORDER_NOT_ACTIVE'; end if;
  elsif o.client_id = auth.uid() or o.merchant_id = auth.uid() then
    v_from := 'client';
    if o.status in ('COMPLETED', 'CANCELLED') then raise exception 'ORDER_NOT_ACTIVE'; end if;
  elsif public.is_admin() then
    v_from := 'admin';
  else
    raise exception 'NOT_ALLOWED';
  end if;

  if length(trim(coalesce(p_body, ''))) = 0 then raise exception 'MISSING_FIELD:body'; end if;
  if (select count(*) from public.order_messages
       where order_id = p_order_id and sender_id = auth.uid() and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'RATE_LIMITED';
  end if;

  insert into public.order_messages (order_id, sender, sender_id, body, quick_key)
  values (p_order_id, v_from, auth.uid(), left(trim(p_body), 1000), p_quick_key)
  returning * into v_row;
  return v_row;
end;
$$;
grant execute on function public.send_order_message(uuid, text, text) to authenticated;

create or replace function public.order_messages_after_insert()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sender <> 'system' then
    perform public.call_edge_function('order-chat', jsonb_build_object('message_id', new.id));
  end if;
  return null;
end;
$$;
create trigger order_messages_relay
  after insert on public.order_messages
  for each row execute function public.order_messages_after_insert();

-- ---------------------------------------------------------------------------
-- order status → WhatsApp to the recipient (in addition to the app push)
-- ---------------------------------------------------------------------------
create or replace function public.orders_after_status_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status or new.arrived_at is distinct from old.arrived_at then
    perform public.call_edge_function('notify-status', jsonb_build_object(
      'order_id', new.id, 'status', new.status, 'arrived', new.arrived_at is not null and old.arrived_at is null
    ));
  end if;
  if new.status is distinct from old.status
     and new.status in ('ASSIGNED', 'PICKED_UP', 'COMPLETED', 'CANCELLED') then
    perform public.call_edge_function('wa-notify', jsonb_build_object('order_id', new.id, 'status', new.status));
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- public tracking page for recipients (no app, no login)
-- ---------------------------------------------------------------------------
create or replace function public.public_track(p_token uuid)
returns table (
  status text, service_type text, sender_name text, captain_name text, vehicle_type text,
  captain_lat numeric, captain_lng numeric, pickup_zone_ar text, pickup_zone_en text,
  dropoff_zone_ar text, dropoff_zone_en text, dropoff_lat numeric, dropoff_lng numeric,
  cash_due_lbp bigint, payment_method text, arrived_at timestamptz, picked_up_at timestamptz,
  completed_at timestamptz, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select o.status, o.service_type,
         coalesce(m.business_name, 'SAREE3'),
         nullif(split_part(coalesce(dp.full_name, ''), ' ', 1), ''),
         d.vehicle_type,
         case when o.status in ('ASSIGNED', 'PICKED_UP') then d.current_lat end,
         case when o.status in ('ASSIGNED', 'PICKED_UP') then d.current_lng end,
         pz.name_ar, pz.name_en, dz.name_ar, dz.name_en,
         o.dropoff_lat, o.dropoff_lng,
         case when o.payment_method = 'CASH' then o.total_lbp else 0 end,
         o.payment_method, o.arrived_at, o.picked_up_at, o.completed_at, o.created_at
    from public.orders o
    left join public.merchants m on m.id = o.merchant_id
    left join public.profiles dp on dp.id = o.driver_id
    left join public.drivers d on d.id = o.driver_id
    left join public.zones pz on pz.id = o.pickup_zone_id
    left join public.zones dz on dz.id = o.dropoff_zone_id
   where o.tracking_token = p_token
     and o.created_at > now() - interval '7 days'
$$;
grant execute on function public.public_track(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- broadcasts: push and/or WhatsApp
-- ---------------------------------------------------------------------------
alter table public.broadcasts
  add column send_push         boolean not null default true,
  add column send_whatsapp     boolean not null default false,
  add column wa_template       text    not null default 'saree3_offer',
  add column wa_sent_count     int,
  add column wa_skipped_count  int;

-- Who a WhatsApp broadcast may reach right now (opted in, not stopped).
create or replace function public.marketing_audience_count()
returns table (opted_in bigint, opted_out bigint, total bigint, sent_last_24h bigint, daily_limit int)
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.contacts where marketing_opt_in and opted_out_at is null),
         (select count(*) from public.contacts where opted_out_at is not null),
         (select count(*) from public.contacts),
         (select count(distinct contact_id) from public.wa_messages
           where category = 'marketing' and direction = 'out' and created_at > now() - interval '24 hours'),
         (select wa_daily_marketing_limit from public.app_settings where id = 1)
   where public.is_admin() or public.is_service_role()
$$;
grant execute on function public.marketing_audience_count() to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.contacts       enable row level security;
alter table public.wa_messages    enable row level security;
alter table public.order_private  enable row level security;
alter table public.order_messages enable row level security;

create policy "contacts: admin" on public.contacts
  for all using (public.is_admin()) with check (public.is_admin());
create policy "contacts: own" on public.contacts
  for select using (profile_id = auth.uid());

create policy "wa_messages: admin" on public.wa_messages
  for all using (public.is_admin()) with check (public.is_admin());

create policy "order_private: sender, shop or admin" on public.order_private
  for select using (
    public.is_admin() or exists (
      select 1 from public.orders o
       where o.id = order_private.order_id and (o.client_id = auth.uid() or o.merchant_id = auth.uid())
    )
  );

create policy "order_messages: people on the order" on public.order_messages
  for select using (
    public.is_admin() or exists (
      select 1 from public.orders o
       where o.id = order_messages.order_id
         and (o.driver_id = auth.uid() or o.client_id = auth.uid() or o.merchant_id = auth.uid())
    )
  );
-- Inserts only through send_order_message() or the service role.

alter table public.order_messages replica identity full;
alter table public.wa_messages replica identity full;
alter table public.contacts replica identity full;
alter publication supabase_realtime add table public.order_messages;
alter publication supabase_realtime add table public.wa_messages;
alter publication supabase_realtime add table public.contacts;
