-- One discount at a time: the "first order" discount is not given while the restaurant has a
-- running offer today (customers got both, e.g. 20% + 20% = 36%). Customers get whichever applies;
-- the first-order banner disappears too because it reads this same function.

create or replace function public.first_order_offer_pct(p_client uuid, p_restaurant uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select case
    when p_client is null or p_restaurant is null then 0
    when exists (
      select 1 from public.orders o
       where o.client_id = p_client and o.restaurant_id = p_restaurant and o.status <> 'CANCELLED'
    ) then 0
    when exists (
      select 1 from public.menu_offers mo
       where mo.restaurant_id = p_restaurant and mo.is_active
         and mo.starts_on <= (now() at time zone 'Asia/Beirut')::date
         and (mo.ends_on is null or mo.ends_on >= (now() at time zone 'Asia/Beirut')::date)
         and (coalesce(array_length(mo.days, 1), 0) = 0
              or extract(isodow from (now() at time zone 'Asia/Beirut')::date)::int = any (mo.days))
    ) then 0
    else coalesce((select r.first_order_off_pct from public.restaurants r
                    where r.id = p_restaurant and r.is_active), 0)
  end;
$$;
