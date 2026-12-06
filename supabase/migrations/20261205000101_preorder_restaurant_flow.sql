-- Pre-orders for restaurants, bakeries, shops and laundries.
-- 1) The place hears about a pre-order the moment it is booked (not only 10 minutes before).
-- 2) Every morning (Beirut) the place gets a reminder for each pre-order due today.
-- 3) When a pre-order comes due, a captain is only called once the place accepted it;
--    otherwise the place gets the normal "new order, accept it" alert.

create or replace function public.orders_after_insert_preorder()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status = 'SCHEDULED' and new.restaurant_id is not null and not coalesce(new.logged_by_driver, false) then
    perform public.call_edge_function('notify-status', jsonb_build_object('order_id', new.id, 'status', 'PREORDER'));
  end if;
  return null;
end;
$$;

drop trigger if exists orders_after_insert_preorder on public.orders;
create trigger orders_after_insert_preorder after insert on public.orders
  for each row execute function public.orders_after_insert_preorder();

create or replace function public.release_due_scheduled_orders()
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  o record;
  v_lead int;
begin
  select greatest(schedule_lead_minutes, 0) into v_lead from public.app_settings where id = 1;
  for o in
    with released as (
      update public.orders
         set status = 'PENDING', dispatch_round = 0
       where status = 'SCHEDULED'
         and scheduled_for <= now() + make_interval(mins => coalesce(v_lead, 10))
      returning id, restaurant_status
    )
    select id, restaurant_status from released
  loop
    if o.restaurant_status = 'WAITING' then
      -- The place has not accepted yet: alert it. Its acceptance calls the captain.
      perform public.call_edge_function('notify-status', jsonb_build_object('order_id', o.id, 'status', 'PLACED'));
    else
      perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', o.id));
    end if;
  end loop;
end;
$$;

create or replace function public.remind_preorders_today()
returns void language plpgsql security definer set search_path to 'public' as $$
declare o record;
begin
  for o in
    select id from public.orders
     where status = 'SCHEDULED' and restaurant_id is not null
       and (scheduled_for at time zone 'Asia/Beirut')::date = (now() at time zone 'Asia/Beirut')::date
  loop
    perform public.call_edge_function('notify-status', jsonb_build_object('order_id', o.id, 'status', 'PREORDER_TODAY'));
  end loop;
end;
$$;

select cron.unschedule('saree3-preorders-today') where exists (select 1 from cron.job where jobname = 'saree3-preorders-today');
select cron.schedule('saree3-preorders-today', '30 5 * * *', $$select public.remind_preorders_today();$$);
