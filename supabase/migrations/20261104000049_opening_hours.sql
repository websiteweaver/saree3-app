-- Opening hours for restaurants and shops (Beirut time). Null = no fixed hours.
-- closes_at earlier than opens_at means the place closes after midnight (10:00 → 03:00).
-- The restaurant's own open/closed switch (is_open) still wins: off = closed.

alter table public.restaurants
  add column if not exists opens_at time,
  add column if not exists closes_at time;

create or replace function public.restaurant_open_now(p_opens time, p_closes time, p_is_open boolean)
returns boolean language sql stable as $$
  with t as (select (now() at time zone 'Asia/Beirut')::time as n)
  select coalesce(p_is_open, true) and (
    p_opens is null or p_closes is null or p_opens = p_closes
    or case when p_opens < p_closes then n >= p_opens and n < p_closes
            else n >= p_opens or n < p_closes end)
  from t;
$$;

-- Orders: the switch blocks every order; the hours block orders for right now
-- (an order booked for later is checked by the restaurant when it comes in).
create or replace function public.orders_restaurant_wait()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.restaurant_status := null;
  if new.restaurant_id is null or new.status not in ('PENDING', 'SCHEDULED') then
    return new;
  end if;
  if exists (select 1 from public.restaurants where id = new.restaurant_id
             and (not is_open or (new.status = 'PENDING' and not public.restaurant_open_now(opens_at, closes_at, true)))) then
    raise exception 'RESTAURANT_CLOSED';
  end if;
  if exists (select 1 from public.restaurant_staff where restaurant_id = new.restaurant_id) then
    new.restaurant_status := 'WAITING';
  end if;
  return new;
end;
$$;

-- Ya Leil Ya Ein: every day from 10:00 AM to 3:00 AM.
update public.restaurants set opens_at = '10:00', closes_at = '03:00' where slug = 'yaleil';
