-- Orders whose drop-off was never chosen (Nov 9: La Tavola booked a delivery with the drop-off pin
-- still on the restaurant: "mazraa → mazraa · 0 km", address just "Beirut").
--   • a delivery can't be booked when the drop-off is the pickup spot (under 100 m) or has no real address
--   • shop addresses saved as a Google plus code ("VFQW+C5X، Beirut") get a readable address
--   • La Tavola's restaurant pin was in the wrong place (latitude 17.9) and is moved to the shop's pin

create or replace function public.orders_dropoff_guard()
returns trigger language plpgsql set search_path = public as $$
declare
  km numeric;
  addr text := lower(btrim(coalesce(new.dropoff_address, '')));
begin
  -- App bookings only: WhatsApp bookings may only know the area (both ends at the area's centre),
  -- and the AI already asks for the exact place.
  if new.service_type not in ('PICKUP_DROPOFF', 'URGENT') or new.booked_via = 'whatsapp' then return new; end if;
  if new.pickup_lat is not null and new.dropoff_lat is not null then
    km := 6371 * 2 * asin(sqrt(
            power(sin(radians(new.dropoff_lat - new.pickup_lat) / 2), 2)
          + cos(radians(new.pickup_lat)) * cos(radians(new.dropoff_lat))
          * power(sin(radians(new.dropoff_lng - new.pickup_lng) / 2), 2)));
    if km < 0.1 then
      raise exception 'DROPOFF_SAME_AS_PICKUP: choose the drop-off on the map' using errcode = 'P0001';
    end if;
  end if;
  if addr = '' or addr in ('beirut', 'بيروت', 'lebanon', 'لبنان', 'beirut, lebanon')
     or addr ~ '^[23456789cfghjmpqrvwx]{4,8}\+[23456789cfghjmpqrvwx]{2,3}' then
    raise exception 'DROPOFF_ADDRESS_MISSING: write the drop-off address' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_dropoff_guard on public.orders;
create trigger orders_dropoff_guard before insert on public.orders
  for each row execute function public.orders_dropoff_guard();

-- Readable shop addresses instead of a plus code.
update public.merchants set address = 'Salim Salam Street, Beirut'
 where id = '25b6c134-89a8-40f3-b55f-a5c8895e63bd' and address ~ '\+';
update public.merchants set address = 'بجانب Milo Chicken، برج حمود'
 where id = 'b6b08961-785b-48e8-b7e8-a214d9050b93' and address ~ '\+';
update public.merchants m
   set address = coalesce((select z.name_en from public.zones z where z.id = m.zone_id), 'Beirut') || ', Beirut'
 where m.address ~ '^[23456789CFGHJMPQRVWX]{4,8}\+';

-- La Tavola: restaurant pin = the shop's pin (it was at latitude 17.9).
update public.restaurants set lat = 33.882096, lng = 35.495381
 where slug = 'la-tavola-beirut' and lat < 30;
