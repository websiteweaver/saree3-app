-- "Almost there" push: when the captain's live location gets close, tell the customer once.
--   Deliveries: after pickup, within 600 m of the drop-off.
--   Moto rides: before pickup, within 600 m of the customer waiting at the pickup point.
-- Driven by the captain's location updates (drivers.current_lat / current_lng).

alter table public.orders add column if not exists near_notified_at timestamptz;

create or replace function public.drivers_after_location()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o record;
begin
  if new.current_lat is null or new.current_lng is null then
    return null;
  end if;
  for o in
    select id from public.orders
     where driver_id = new.id
       and near_notified_at is null
       and (
         (status = 'PICKED_UP' and service_type <> 'URGENT'
            and public.haversine_km(dropoff_lat, dropoff_lng, new.current_lat, new.current_lng) <= 0.6)
         or
         (status = 'ASSIGNED' and service_type = 'URGENT' and arrived_at is null
            and public.haversine_km(pickup_lat, pickup_lng, new.current_lat, new.current_lng) <= 0.6)
       )
  loop
    update public.orders set near_notified_at = now() where id = o.id and near_notified_at is null;
    if found then
      perform public.call_edge_function('notify-status', jsonb_build_object('order_id', o.id, 'status', 'NEAR'));
    end if;
  end loop;
  return null;
end;
$$;

drop trigger if exists drivers_after_location on public.drivers;
create trigger drivers_after_location
  after update of current_lat, current_lng on public.drivers
  for each row
  when (new.current_lat is distinct from old.current_lat or new.current_lng is distinct from old.current_lng)
  execute function public.drivers_after_location();

-- "We got your order" push the moment an order is placed (not for later-scheduled orders,
-- and not for deliveries a captain logs after the fact).
create or replace function public.orders_after_insert_placed()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.logged_by_driver, false) then return null; end if;
  if new.scheduled_for is not null and new.scheduled_for > now() + interval '10 minutes' then return null; end if;
  if new.status <> 'PENDING' then return null; end if;
  perform public.call_edge_function('notify-status', jsonb_build_object('order_id', new.id, 'status', 'PLACED'));
  return null;
end;
$$;

drop trigger if exists orders_after_insert_placed on public.orders;
create trigger orders_after_insert_placed
  after insert on public.orders
  for each row execute function public.orders_after_insert_placed();
