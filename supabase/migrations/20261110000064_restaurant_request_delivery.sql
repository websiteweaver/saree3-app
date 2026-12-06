-- A restaurant can book a SAREE3 captain from its own app for a customer who ordered from it
-- directly (phone, Instagram, walk-in). Pickup = the restaurant; the captain collects the food
-- bill + the delivery fee in cash from the customer, like a normal order.
alter table public.orders add column if not exists sent_by_restaurant_id uuid references public.restaurants (id) on delete set null;
create index if not exists orders_sent_by_restaurant on public.orders (sent_by_restaurant_id, created_at desc) where sent_by_restaurant_id is not null;

create or replace function public.restaurant_request_delivery(
  p_restaurant uuid, p_name text, p_phone text, p_address text,
  p_lat numeric, p_lng numeric, p_amount numeric, p_currency text, p_notes text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  r public.restaurants;
  v_id uuid;
begin
  if not exists (select 1 from public.restaurant_staff where restaurant_id = p_restaurant and profile_id = auth.uid())
     and not public.is_admin() then
    raise exception 'NOT_ALLOWED';
  end if;
  select * into r from public.restaurants where id = p_restaurant;
  if r.lat is null then raise exception 'MISSING_FIELD:pickup_address'; end if;

  insert into public.orders (
    client_id, service_type, pickup_address, pickup_lat, pickup_lng,
    dropoff_address, dropoff_lat, dropoff_lng, recipient_name, recipient_phone,
    item_price_amount, item_currency, package_notes, store_name, payment_method, sent_by_restaurant_id)
  values (
    auth.uid(), 'PICKUP_DROPOFF', coalesce(nullif(btrim(r.address), ''), coalesce(r.name_ar, r.name)), r.lat, r.lng,
    btrim(p_address), p_lat, p_lng, btrim(p_name), btrim(p_phone),
    p_amount, case when p_currency = 'LBP' then 'LBP' else 'USD' end,
    '🍽️ ' || r.name || coalesce(' · ' || nullif(btrim(p_notes), ''), ''), r.name, 'CASH', r.id)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.restaurant_request_delivery(uuid, text, text, text, numeric, numeric, numeric, text, text) from public, anon;
grant execute on function public.restaurant_request_delivery(uuid, text, text, text, numeric, numeric, numeric, text, text) to authenticated;

-- The restaurant sees the deliveries it booked.
drop policy if exists orders_sent_by_restaurant_read on public.orders;
create policy orders_sent_by_restaurant_read on public.orders for select to authenticated
  using (sent_by_restaurant_id is not null and exists (
    select 1 from public.restaurant_staff s where s.restaurant_id = orders.sent_by_restaurant_id and s.profile_id = auth.uid()));
