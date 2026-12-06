-- Monthly statement per place (restaurant, bakery, shop, laundry), built from real orders.
-- Cash orders: the captain pays the place for the goods at pickup, then collects goods + delivery fee from the customer.
-- So nothing is owed between SAREE3 and the place; the statement shows volume, goods paid to the place and SAREE3's fees.
create or replace function public.admin_place_statements(p_month date)
returns table(restaurant_id uuid, name text, name_ar text, month_start date,
              orders int, cancelled int, goods_lbp bigint, fees_lbp bigint, discounts_lbp bigint, digital_lbp bigint)
language plpgsql stable security definer set search_path to 'public' as $f$
declare
  v_from timestamptz := (date_trunc('month', p_month)::timestamp at time zone 'Asia/Beirut');
  v_to   timestamptz := ((date_trunc('month', p_month) + interval '1 month')::timestamp at time zone 'Asia/Beirut');
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  return query
  select r.id, r.name, r.name_ar, date_trunc('month', p_month)::date,
         (count(o.id) filter (where o.status = 'COMPLETED'))::int,
         (count(o.id) filter (where o.status = 'CANCELLED'))::int,
         coalesce(sum(o.item_price_lbp) filter (where o.status = 'COMPLETED'), 0)::bigint,
         coalesce(sum(o.delivery_fee_lbp) filter (where o.status = 'COMPLETED'), 0)::bigint,
         coalesce(sum(o.discount_lbp) filter (where o.status = 'COMPLETED'), 0)::bigint,
         coalesce(sum(o.total_lbp) filter (where o.status = 'COMPLETED' and o.payment_method <> 'CASH'), 0)::bigint
    from public.restaurants r
    left join public.orders o
      on coalesce(o.restaurant_id, o.sent_by_restaurant_id) = r.id
     and o.created_at >= v_from and o.created_at < v_to
   group by r.id, r.name, r.name_ar
   order by 5 desc, r.name;
end;
$f$;
