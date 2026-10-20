-- Prices are set in US dollars ($3, $5…) and shown as "$3 · 268,500 L.L".
--
-- Everything that moves money (orders, wallets, statements) still runs in LBP,
-- so nothing downstream changes. What changes is where the numbers come from:
-- the admin now types the fees in dollars, and each *_lbp fee is worked out
-- here as dollars × today's rate. Change the rate in Admin → Pricing and every
-- fee follows, so $3 stays $3.

-- 1. Dollar prices next to the LBP ones ---------------------------------------
alter table public.app_settings add column if not exists beirut_flat_usd           numeric(10, 2);
alter table public.app_settings add column if not exists greater_beirut_flat_usd   numeric(10, 2);
alter table public.app_settings add column if not exists outside_base_usd          numeric(10, 2);
alter table public.app_settings add column if not exists per_km_near_usd           numeric(10, 2);
alter table public.app_settings add column if not exists per_km_far_usd            numeric(10, 2);
alter table public.app_settings add column if not exists urgent_surcharge_usd      numeric(10, 2);
alter table public.app_settings add column if not exists store_order_surcharge_usd numeric(10, 2);
alter table public.app_settings add column if not exists round_to_usd              numeric(10, 2);
alter table public.zones        add column if not exists flat_price_usd            numeric(10, 2);

-- Start from today's LBP fees: whole dollars for flat fees (300,000 → $3,
-- 450,000 → $5), 5 cents for per-km, fees rounded up to the next 50 cents.
update public.app_settings s
   set beirut_flat_usd           = coalesce(beirut_flat_usd,           round(s.beirut_flat_lbp::numeric           / s.usd_rate_lbp)),
       greater_beirut_flat_usd   = coalesce(greater_beirut_flat_usd,   round(s.greater_beirut_flat_lbp::numeric   / s.usd_rate_lbp)),
       outside_base_usd          = coalesce(outside_base_usd,          round(s.outside_base_lbp::numeric          / s.usd_rate_lbp)),
       per_km_near_usd           = coalesce(per_km_near_usd,           round(s.per_km_near_lbp::numeric  / s.usd_rate_lbp * 20) / 20),
       per_km_far_usd            = coalesce(per_km_far_usd,            round(s.per_km_far_lbp::numeric   / s.usd_rate_lbp * 20) / 20),
       urgent_surcharge_usd      = coalesce(urgent_surcharge_usd,      round(s.urgent_surcharge_lbp::numeric      / s.usd_rate_lbp)),
       store_order_surcharge_usd = coalesce(store_order_surcharge_usd, round(s.store_order_surcharge_lbp::numeric / s.usd_rate_lbp)),
       round_to_usd              = coalesce(round_to_usd, 0.5)
 where id = 1;

update public.zones z
   set flat_price_usd = round(z.flat_price_lbp::numeric / s.usd_rate_lbp)
  from public.app_settings s
 where s.id = 1 and z.flat_price_lbp is not null and z.flat_price_usd is null;

-- 2. LBP fees always follow the dollar prices --------------------------------
create or replace function public.settings_usd_to_lbp()
returns trigger language plpgsql as $$
declare r numeric := greatest(coalesce(new.usd_rate_lbp, 89500), 1);
begin
  if new.beirut_flat_usd           is not null then new.beirut_flat_lbp           := round(new.beirut_flat_usd           * r); end if;
  if new.greater_beirut_flat_usd   is not null then new.greater_beirut_flat_lbp   := round(new.greater_beirut_flat_usd   * r); end if;
  if new.outside_base_usd          is not null then new.outside_base_lbp          := round(new.outside_base_usd          * r); end if;
  if new.per_km_near_usd           is not null then new.per_km_near_lbp           := round(new.per_km_near_usd           * r); end if;
  if new.per_km_far_usd            is not null then new.per_km_far_lbp            := round(new.per_km_far_usd            * r); end if;
  if new.urgent_surcharge_usd      is not null then new.urgent_surcharge_lbp      := round(new.urgent_surcharge_usd      * r); end if;
  if new.store_order_surcharge_usd is not null then new.store_order_surcharge_lbp := round(new.store_order_surcharge_usd * r); end if;
  -- Fees round up to a dollar step (50 cents = 44,750 L.L at 89,500), so $3 stays exactly $3.
  if new.round_to_usd is not null and new.round_to_usd > 0 then
    new.round_to_lbp := greatest(round(new.round_to_usd * r), 1);
  end if;
  return new;
end;
$$;
drop trigger if exists app_settings_usd_to_lbp on public.app_settings;
create trigger app_settings_usd_to_lbp before insert or update on public.app_settings
  for each row execute function public.settings_usd_to_lbp();

-- A zone's own flat price, same idea.
create or replace function public.zone_usd_to_lbp()
returns trigger language plpgsql as $$
declare r numeric;
begin
  select usd_rate_lbp into r from public.app_settings where id = 1;
  new.flat_price_lbp := case when new.flat_price_usd is null then null
                             else round(new.flat_price_usd * greatest(coalesce(r, 89500), 1)) end;
  return new;
end;
$$;
drop trigger if exists zones_usd_to_lbp on public.zones;
create trigger zones_usd_to_lbp before insert or update of flat_price_usd on public.zones
  for each row execute function public.zone_usd_to_lbp();

-- New rate → every zone price follows.
create or replace function public.rate_changed_reprice_zones()
returns trigger language plpgsql as $$
begin
  if new.usd_rate_lbp is distinct from old.usd_rate_lbp then
    update public.zones set flat_price_usd = flat_price_usd where flat_price_usd is not null;
  end if;
  return null;
end;
$$;
drop trigger if exists app_settings_reprice_zones on public.app_settings;
create trigger app_settings_reprice_zones after update on public.app_settings
  for each row execute function public.rate_changed_reprice_zones();

-- Apply it now.
update public.app_settings set updated_at = now() where id = 1;
update public.zones set flat_price_usd = flat_price_usd where flat_price_usd is not null;
