-- The restaurant can reach the captain of its own deliveries (orders it booked, or customer
-- orders from its menu) while the captain is on the way: name, motorbike, and phone to call / WhatsApp.
create or replace function public.restaurant_order_captain(p_order uuid)
returns table (driver_name text, driver_phone text, vehicle_type text, plate_number text)
language sql stable security definer set search_path = public as $$
  select dp.full_name, dp.phone_number, d.vehicle_type, d.plate_number
    from public.orders o
    join public.profiles dp on dp.id = o.driver_id
    left join public.drivers d on d.id = o.driver_id
   where o.id = p_order
     and o.status in ('ASSIGNED', 'PICKED_UP')
     and (public.is_admin() or exists (
           select 1 from public.restaurant_staff s
            where s.profile_id = auth.uid()
              and s.restaurant_id in (o.restaurant_id, o.sent_by_restaurant_id)));
$$;
revoke all on function public.restaurant_order_captain(uuid) from public, anon;
grant execute on function public.restaurant_order_captain(uuid) to authenticated;
