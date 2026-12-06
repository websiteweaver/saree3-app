-- 1. Daily-menu reminder: at 10:30 (Beirut) the team is told which home kitchens haven't sent
--    today's menu yet, so someone calls them before lunch.
-- 2. Daily health report at 21:00 (Beirut): what failed in the last 24 hours (WhatsApp messages,
--    voice notes, photos), stuck and cancelled orders, paid WhatsApp — to the admins' phones.
-- 3. Wrong data stopped at the door: a restaurant or shop pin outside Lebanon is refused, and a
--    Google plus code ("VFQW+C5X") saved as an address is replaced with the area's name.

-- 1 ── Menu reminder ────────────────────────────────────────────────────────────────────────────
create or replace function public.remind_missing_daily_menus()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Beirut')::date;
  v_names text[];
begin
  select array_agg(coalesce(r.name_ar, r.name) order by r.name) into v_names
    from public.restaurants r
   where r.daily_menu and r.is_active
     and not exists (select 1 from public.menu_items m
                      where m.restaurant_id = r.id and m.daily and m.available_on = v_today and m.is_available);
  if v_names is not null then
    perform public.call_edge_function('ops-alerts', jsonb_build_object('menu_missing', to_jsonb(v_names)));
  end if;
end;
$$;
revoke all on function public.remind_missing_daily_menus() from public, anon, authenticated;

-- 2 ── Daily health report ──────────────────────────────────────────────────────────────────────
create or replace function public.daily_health_report()
returns void language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  select jsonb_build_object(
    'wa_failed',      (select count(*) from public.wa_messages where direction = 'out' and status = 'failed' and created_at > now() - interval '24 hours'),
    'voice_failed',   (select count(*) from public.wa_messages where meta ? 'voice_error' and created_at > now() - interval '24 hours'),
    'media_failed',   (select count(*) from public.wa_messages where meta ? 'media_error' and created_at > now() - interval '24 hours'),
    'stuck',          (select count(*) from public.orders where stuck_alerted_at > now() - interval '24 hours'),
    'cancelled',      (select count(*) from public.orders where status = 'CANCELLED' and cancelled_at > now() - interval '24 hours'),
    'completed',      (select count(*) from public.orders where status = 'COMPLETED' and completed_at > now() - interval '24 hours'),
    'paid_whatsapp',  (select count(*) from public.wa_messages where billable and created_at > now() - interval '24 hours')
  ) into v;
  perform public.call_edge_function('ops-alerts', jsonb_build_object('health', v));
end;
$$;
revoke all on function public.daily_health_report() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('saree3-menu-reminder', 'saree3-health-report');
    -- UTC times: 08:30 / 19:00 UTC = 10:30 / 21:00 in Beirut (winter), 11:30 / 22:00 in summer.
    perform cron.schedule('saree3-menu-reminder', '30 8 * * *', 'select public.remind_missing_daily_menus();');
    perform cron.schedule('saree3-health-report', '0 19 * * *', 'select public.daily_health_report();');
  end if;
end $$;

-- 3 ── Data checks ──────────────────────────────────────────────────────────────────────────────
create or replace function public.place_data_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_area text;
begin
  if new.lat is not null and new.lng is not null
     and not (new.lat::numeric between 33.0 and 34.75 and new.lng::numeric between 35.0 and 36.7) then
    raise exception 'PIN_OUTSIDE_LEBANON: the location pin must be in Lebanon' using errcode = 'P0001';
  end if;
  if new.address ~* '^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{0,3}' then
    select z.name_en into v_area from public.zones z
     where new.lat is not null and z.id = public.zone_for(new.lat::numeric, new.lng::numeric);
    new.address := coalesce(v_area || ', Beirut', 'Beirut');
  end if;
  return new;
end;
$$;

drop trigger if exists restaurants_place_guard on public.restaurants;
create trigger restaurants_place_guard before insert or update of lat, lng, address on public.restaurants
  for each row execute function public.place_data_guard();
drop trigger if exists merchants_place_guard on public.merchants;
create trigger merchants_place_guard before insert or update of lat, lng, address on public.merchants
  for each row execute function public.place_data_guard();
