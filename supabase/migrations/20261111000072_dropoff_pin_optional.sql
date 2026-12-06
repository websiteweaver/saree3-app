-- Customers type the address (like Toters); dragging the map is optional. A drop-off left on the
-- pickup pin is no longer refused (it made one customer retry 30 times): the app now finds the place
-- from the typed street, and the captain goes by the written address and the phone call anyway.
-- Still refused: a drop-off with no real address ("Beirut", a plus code, empty).
create or replace function public.orders_dropoff_guard()
returns trigger language plpgsql set search_path = public as $$
declare
  addr text := lower(btrim(coalesce(new.dropoff_address, '')));
begin
  if new.service_type not in ('PICKUP_DROPOFF', 'URGENT') or new.booked_via = 'whatsapp' then return new; end if;
  if addr = '' or addr in ('beirut', 'بيروت', 'lebanon', 'لبنان', 'beirut, lebanon')
     or addr ~ '^[23456789cfghjmpqrvwx]{4,8}\+[23456789cfghjmpqrvwx]{2,3}' then
    raise exception 'DROPOFF_ADDRESS_MISSING: write the drop-off address' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
