-- ============================================================================
-- SAREE3 · first order free + automatic notifications for new stores and offers
--
-- 1. A new customer's first order has free delivery (app_settings.first_order_free,
--    on by default). The app shows it on the home screen and in a welcome pop-up.
-- 2. Every customer gets a push notification, like the delivery apps do, when:
--      • a new restaurant / shop goes live ("New stores just dropped 😍" — stores that
--        go live close together are sent as one notification),
--      • a restaurant starts a first-order offer (first_order_off_pct),
--      • an admin creates a promo code with "announce" switched on.
--    Notifications wait in public.announcements and go out every 10 minutes between
--    10:00 and 21:00 Beirut time (never at night). Switches: announce_new_stores,
--    announce_offers.
-- ============================================================================

alter table public.app_settings
  add column if not exists first_order_free    boolean not null default true,
  add column if not exists announce_new_stores boolean not null default true,
  add column if not exists announce_offers     boolean not null default true;

alter table public.promo_codes
  add column if not exists announce     boolean not null default false,
  add column if not exists announced_at timestamptz;

alter table public.broadcasts
  add column if not exists restaurant_id uuid references public.restaurants (id) on delete set null,
  add column if not exists automatic     boolean not null default false;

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

  -- Welcome offer: a new customer's first order has a free delivery fee.
  if s.first_order_free and v_client is not null and v_merchant.id is null
     and not exists (select 1 from public.orders o where o.client_id = v_client and o.status <> 'CANCELLED') then
    discount_lbp    := delivery_fee_lbp;
    discount_reason := 'FIRST_ORDER_FREE';
  end if;

  -- Launch offer: the client's 2nd order has a free delivery fee.
  if discount_lbp = 0 and s.second_order_free and v_client is not null and v_merchant.id is null then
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
-- Announcements waiting to be sent
-- ---------------------------------------------------------------------------
create table if not exists public.announcements (
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('NEW_STORE', 'OFFER')),
  restaurant_id uuid references public.restaurants (id) on delete cascade,
  promo_code    text,
  title_ar      text,
  body_ar       text,
  title_en      text,
  body_en       text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz,
  broadcast_id  bigint references public.broadcasts (id) on delete set null
);
alter table public.announcements enable row level security;
drop policy if exists "announcements: admins" on public.announcements;
create policy "announcements: admins" on public.announcements for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- A restaurant goes live, or starts a first-order offer.
create or replace function public.restaurants_announce()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.app_settings;
begin
  select * into s from public.app_settings where id = 1;
  if not new.is_active then return null; end if;

  if s.announce_new_stores and (tg_op = 'INSERT' or not old.is_active)
     and not exists (select 1 from public.announcements a where a.kind = 'NEW_STORE' and a.restaurant_id = new.id
                       and a.created_at > now() - interval '30 days') then
    insert into public.announcements (kind, restaurant_id) values ('NEW_STORE', new.id);
  end if;

  if s.announce_offers and coalesce(new.first_order_off_pct, 0) > 0
     and (tg_op = 'INSERT' or coalesce(old.first_order_off_pct, 0) <> new.first_order_off_pct) then
    insert into public.announcements (kind, restaurant_id, title_ar, body_ar, title_en, body_en)
    values ('OFFER', new.id,
            '🎁 خصم ' || new.first_order_off_pct || '% من ' || new.name_ar,
            'على أول طلب إلك من ' || new.name_ar || '! اطلب هلّق عبر سريع 🛵',
            '🎁 ' || new.first_order_off_pct || '% off at ' || new.name,
            'On your first order from ' || new.name || '. Order now on SAREE3 🛵');
  end if;
  return null;
end;
$$;
drop trigger if exists restaurants_announce on public.restaurants;
create trigger restaurants_announce after insert or update of is_active, first_order_off_pct on public.restaurants
  for each row execute function public.restaurants_announce();

-- An admin creates (or switches on) a promo code marked "announce".
create or replace function public.promo_codes_announce()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.app_settings;
  v_ar text;
  v_en text;
begin
  select * into s from public.app_settings where id = 1;
  if not (s.announce_offers and new.announce and new.is_active) or new.announced_at is not null then
    return new;
  end if;
  if new.discount_type = 'PERCENT' and new.discount_value >= 100 then
    v_ar := 'توصيل مجاني'; v_en := 'free delivery';
  elsif new.discount_type = 'PERCENT' then
    v_ar := 'خصم ' || new.discount_value || '% على التوصيل'; v_en := new.discount_value || '% off delivery';
  else
    v_ar := 'خصم ' || to_char(new.discount_value, 'FM999,999,999') || ' ل.ل على التوصيل';
    v_en := to_char(new.discount_value, 'FM999,999,999') || ' LBP off delivery';
  end if;
  insert into public.announcements (kind, promo_code, title_ar, body_ar, title_en, body_en)
  values ('OFFER', new.code,
          '🎁 كود ' || new.code || ': ' || v_ar,
          coalesce(nullif(trim(new.description), ''), 'استعمل الكود ' || new.code || ' بطلبك الجاي عبر سريع 🛵')
            || case when new.valid_until is not null then ' (لغاية ' || to_char(new.valid_until at time zone 'Asia/Beirut', 'DD/MM') || ')' else '' end,
          '🎁 Code ' || new.code || ': ' || v_en,
          'Use ' || new.code || ' on your next SAREE3 order 🛵');
  new.announced_at := now();
  return new;
end;
$$;
drop trigger if exists promo_codes_announce on public.promo_codes;
create trigger promo_codes_announce before insert or update of announce, is_active on public.promo_codes
  for each row execute function public.promo_codes_announce();

-- Every 10 minutes: send what is waiting (daytime only).
create or replace function public.send_announcements()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_hour int := extract(hour from now() at time zone 'Asia/Beirut');
  v_ids bigint[];
  v_names_ar text;
  v_names_en text;
  v_one uuid;
  v_b bigint;
  v_sent int := 0;
  rec record;
begin
  if v_hour < 10 or v_hour >= 21 then return 0; end if;

  -- New stores: everything that went live in the last batch, in one notification.
  select array_agg(a.id order by a.id),
         string_agg(r.name_ar, '، ' order by a.id),
         string_agg(r.name, ', ' order by a.id),
         case when count(*) = 1 then min(r.id::text)::uuid end
    into v_ids, v_names_ar, v_names_en, v_one
    from public.announcements a join public.restaurants r on r.id = a.restaurant_id
   where a.kind = 'NEW_STORE' and a.sent_at is null and r.is_active
     and a.created_at < now() - interval '10 minutes';
  if v_ids is not null then
    insert into public.broadcasts (audience, title_ar, body_ar, title_en, body_en, send_push, send_whatsapp, restaurant_id, automatic)
    values ('CLIENTS', '🆕 مطاعم جديدة على سريع 😍', v_names_ar, 'New stores just dropped 😍', v_names_en, true, false, v_one, true)
    returning id into v_b;
    update public.announcements set sent_at = now(), broadcast_id = v_b where id = any (v_ids);
    perform public.call_edge_function('broadcast', jsonb_build_object('broadcast_id', v_b));
    v_sent := v_sent + 1;
  end if;

  -- Offers: one notification each, at most 2 per run so customers aren't flooded.
  for rec in
    select * from public.announcements
     where kind = 'OFFER' and sent_at is null and created_at < now() - interval '10 minutes'
     order by id limit 2
  loop
    insert into public.broadcasts (audience, title_ar, body_ar, title_en, body_en, send_push, send_whatsapp, restaurant_id, automatic)
    values ('CLIENTS', rec.title_ar, rec.body_ar, rec.title_en, rec.body_en, true, false, rec.restaurant_id, true)
    returning id into v_b;
    update public.announcements set sent_at = now(), broadcast_id = v_b where id = rec.id;
    perform public.call_edge_function('broadcast', jsonb_build_object('broadcast_id', v_b));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;
revoke all on function public.send_announcements() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'saree3-announcements';
    perform cron.schedule('saree3-announcements', '*/10 * * * *', 'select public.send_announcements();');
  end if;
end $$;
