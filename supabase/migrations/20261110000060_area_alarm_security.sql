-- 1. Beirut and its suburbs only (app and WhatsApp): no order whose pickup or drop-off is outside
--    Greater Beirut. An admin can still create one by hand. Switch: app_settings.service_area_beirut_only.
-- 2. Stuck-order alarm: an order still searching for a captain 8 minutes on (or a restaurant that
--    hasn't answered) → app notification to the admins + WhatsApp copy to the team (ops-alerts).
-- 3. Security clean-up from Supabase's security advisor.

-- 1 ── Service area ─────────────────────────────────────────────────────────────────────────────
alter table public.app_settings add column if not exists service_area_beirut_only boolean not null default true;

create or replace function public.orders_area_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if not coalesce((select service_area_beirut_only from public.app_settings where id = 1), true) then return new; end if;
  if (new.pickup_lat is not null and public.region_for(new.pickup_lat, new.pickup_lng) = 'OUTSIDE')
     or (new.dropoff_lat is not null and public.region_for(new.dropoff_lat, new.dropoff_lng) = 'OUTSIDE') then
    raise exception 'OUT_OF_AREA: SAREE3 delivers in Beirut and its suburbs only' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_area_guard on public.orders;
create trigger orders_area_guard before insert on public.orders
  for each row execute function public.orders_area_guard();

-- 2 ── Stuck-order alarm ────────────────────────────────────────────────────────────────────────
alter table public.orders add column if not exists stuck_alerted_at timestamptz;

create or replace function public.alert_stuck_orders()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ids uuid[];
begin
  with stuck as (
    select id from public.orders
     where status = 'PENDING'
       and stuck_alerted_at is null
       and coalesce(restaurant_answered_at, created_at) < now() - interval '8 minutes'
       and created_at > now() - interval '6 hours'
     limit 20
  ), marked as (
    update public.orders o set stuck_alerted_at = now() from stuck where o.id = stuck.id returning o.id
  )
  select array_agg(id) into v_ids from marked;
  if v_ids is not null then
    perform public.call_edge_function('ops-alerts', jsonb_build_object('order_ids', to_jsonb(v_ids)));
  end if;
end;
$$;
revoke all on function public.alert_stuck_orders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'saree3-stuck-orders';
    perform cron.schedule('saree3-stuck-orders', '*/2 * * * *', 'select public.alert_stuck_orders();');
  end if;
end $$;

-- 3 ── Security ─────────────────────────────────────────────────────────────────────────────────
-- Fixed search_path on helper functions (advisor 0011).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       'haversine_km','is_service_role','is_trusted','enter_trusted','orders_compute_total','driver_available_credit',
       'mask_phone','normalize_lb_phone','normalize_search','touch_client_address','address_line','restaurants_touch',
       'zone_usd_to_lbp','rate_changed_reprice_zones','dish_key','settings_usd_to_lbp','beirut_today','lb_mobile',
       'restaurant_open_now')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.sig);
  end loop;
end $$;

-- Signed-in actions: nobody without an account can call them (advisor 0028). They still check
-- the caller inside; this just closes the door to anonymous calls.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       'accept_order','account_deletion_blocker','admin_assign_order','admin_complete_order','admin_link_restaurant_staff',
       'admin_merchant_statements','admin_override_fee','admin_record_settlement','admin_set_driver','admin_set_merchant',
       'admin_verify_payment','advance_order','answer_substitution','cancel_order','decline_order','driver_log_merchant_order',
       'marketing_audience_count','merchant_statement','my_points','my_restaurants','order_people','propose_substitution',
       'rate_order','reorder_source','restaurant_answer','restaurant_mark_ready','restaurant_staff_list','send_order_message',
       'submit_payment_proof','use_client_address','wa_paid_this_month','register_push_token','restaurant_set_dish',
       'restaurant_set_hours','restaurant_set_open','set_dish_today')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;

-- Jobs only the database itself runs (cron): not callable from the app at all.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('redispatch_pending_orders', 'release_due_scheduled_orders', 'rls_auto_enable')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
