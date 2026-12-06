-- Restaurant app (like Toters' partner app), for every restaurant on SAREE3.
--
-- A restaurant's own account (the owner, a cashier…) is linked to the restaurant by an admin.
-- From then on, every order from its menu:
--   1. reaches the restaurant the moment the customer orders (push + live screen) and WAITS;
--      captains are not offered it yet;
--   2. the restaurant accepts (with a preparation time) or rejects it (the order is cancelled
--      and the customer told why);
--   3. accepted → captains are offered it; the restaurant marks it "ready" when it's packed;
--   4. every step (captain accepted, at the restaurant, picked up, delivered, cancelled) is
--      pushed to the customer, the captain, the restaurant and the admins.
-- A restaurant without a linked account keeps working as before (WhatsApp when a captain accepts).

-- 1. Who works at which restaurant -------------------------------------------
create table if not exists public.restaurant_staff (
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (restaurant_id, profile_id)
);
alter table public.restaurant_staff enable row level security;
drop policy if exists "restaurant_staff: own rows" on public.restaurant_staff;
create policy "restaurant_staff: own rows" on public.restaurant_staff
  for select using (profile_id = auth.uid() or public.is_admin());
drop policy if exists "restaurant_staff: admin writes" on public.restaurant_staff;
create policy "restaurant_staff: admin writes" on public.restaurant_staff
  for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.is_restaurant_staff(p_restaurant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.restaurant_staff where restaurant_id = p_restaurant and profile_id = auth.uid());
$$;
grant execute on function public.is_restaurant_staff(uuid) to authenticated;

-- The restaurants the signed-in person runs (empty for everyone else).
create or replace function public.my_restaurants()
returns setof public.restaurants language sql stable security definer set search_path = public as $$
  select r.* from public.restaurants r
   where r.id in (select restaurant_id from public.restaurant_staff where profile_id = auth.uid())
   order by r.sort;
$$;
grant execute on function public.my_restaurants() to authenticated;

-- 2. Open / closed, and the restaurant's answer on each order ------------------
alter table public.restaurants add column if not exists is_open boolean not null default true;

alter table public.orders
  add column if not exists restaurant_status      text check (restaurant_status in ('WAITING', 'ACCEPTED', 'READY', 'REJECTED')),
  add column if not exists restaurant_answered_at timestamptz,
  add column if not exists restaurant_ready_at    timestamptz,
  add column if not exists prep_minutes           int check (prep_minutes between 0 and 180);

-- Staff read their restaurant's orders (live screen); nothing else.
drop policy if exists "orders: restaurant staff read" on public.orders;
create policy "orders: restaurant staff read" on public.orders
  for select using (restaurant_id is not null and public.is_restaurant_staff(restaurant_id));

-- A new order from a restaurant that has the app waits for the restaurant.
-- Runs after the price is worked out (orders_before_insert, zz_*) and before the first-order offer (zzy_*).
create or replace function public.orders_restaurant_wait()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.restaurant_status := null;
  if new.restaurant_id is null or new.status not in ('PENDING', 'SCHEDULED') then
    return new;
  end if;
  if exists (select 1 from public.restaurants where id = new.restaurant_id and not is_open) then
    raise exception 'RESTAURANT_CLOSED';
  end if;
  if exists (select 1 from public.restaurant_staff where restaurant_id = new.restaurant_id) then
    new.restaurant_status := 'WAITING';
  end if;
  return new;
end;
$$;
drop trigger if exists zzw_orders_restaurant_wait on public.orders;
create trigger zzw_orders_restaurant_wait before insert on public.orders
  for each row execute function public.orders_restaurant_wait();

-- 3. Captains are only offered a restaurant order once the restaurant accepted it ------
create or replace function public.orders_after_insert_dispatch()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'SCHEDULED' or new.restaurant_status = 'WAITING' then
    return null;
  end if;
  perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', new.id));
  return null;
end;
$$;

create or replace function public.redispatch_pending_orders()
returns void
language plpgsql security definer set search_path = public as $$
declare
  o record;
begin
  for o in
    select id from public.orders
     where status = 'PENDING'
       and coalesce(restaurant_status, '') <> 'WAITING'
       and greatest(created_at, coalesce(scheduled_for - interval '15 minutes', created_at), coalesce(restaurant_answered_at, created_at))
           between now() - interval '30 minutes' and now() - interval '45 seconds'
  loop
    perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', o.id));
  end loop;
end;
$$;

-- 4. The restaurant's buttons ----------------------------------------------------
-- Accept (with minutes to prepare) or reject (with a reason). Rejecting cancels the order.
create or replace function public.restaurant_answer(p_order uuid, p_accept boolean, p_minutes int default null, p_reason text default null)
returns public.orders language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.restaurant_id is null or not (public.is_restaurant_staff(o.restaurant_id) or public.is_admin()) then
    raise exception 'NOT_ALLOWED';
  end if;
  if o.restaurant_status is distinct from 'WAITING' or o.status not in ('PENDING', 'SCHEDULED') then
    raise exception 'ALREADY_ANSWERED';
  end if;
  if p_accept then
    update public.orders
       set restaurant_status = 'ACCEPTED', restaurant_answered_at = now(),
           prep_minutes = least(greatest(coalesce(p_minutes, 15), 0), 180)
     where id = p_order returning * into o;
  else
    update public.orders
       set restaurant_status = 'REJECTED', restaurant_answered_at = now(),
           status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(),
           cancel_reason = 'RESTAURANT_REJECTED', cancel_note = nullif(trim(coalesce(p_reason, '')), '')
     where id = p_order returning * into o;
    if o.promo_code is not null then
      update public.promo_codes set used_count = greatest(used_count - 1, 0) where code = o.promo_code;
    end if;
    update public.order_offers set response = 'EXPIRED' where order_id = p_order and response = 'SENT';
  end if;
  return o;
end;
$$;
grant execute on function public.restaurant_answer(uuid, boolean, int, text) to authenticated;

-- The food is packed and waiting for the captain.
create or replace function public.restaurant_mark_ready(p_order uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.restaurant_id is null or not (public.is_restaurant_staff(o.restaurant_id) or public.is_admin()) then
    raise exception 'NOT_ALLOWED';
  end if;
  if o.restaurant_status is distinct from 'ACCEPTED' or o.status not in ('PENDING', 'ASSIGNED') then
    raise exception 'NOT_ACCEPTED';
  end if;
  update public.orders set restaurant_status = 'READY', restaurant_ready_at = now() where id = p_order returning * into o;
  return o;
end;
$$;
grant execute on function public.restaurant_mark_ready(uuid) to authenticated;

-- Sold out / back on, and price changes, for the restaurant's own dishes.
create or replace function public.restaurant_set_dish(p_item uuid, p_available boolean default null, p_price_lbp bigint default null)
returns public.menu_items language plpgsql security definer set search_path = public as $$
declare
  m public.menu_items;
begin
  select * into m from public.menu_items where id = p_item;
  if m.id is null or not (public.is_restaurant_staff(m.restaurant_id) or public.is_admin()) then
    raise exception 'NOT_ALLOWED';
  end if;
  if p_price_lbp is not null and (p_price_lbp < 0 or p_price_lbp > 100000000) then
    raise exception 'BAD_PRICE';
  end if;
  update public.menu_items
     set is_available = coalesce(p_available, is_available),
         price_lbp    = coalesce(p_price_lbp, price_lbp)
   where id = p_item returning * into m;
  return m;
end;
$$;
grant execute on function public.restaurant_set_dish(uuid, boolean, bigint) to authenticated;

-- Open / close the kitchen (closed = customers can't order from it).
create or replace function public.restaurant_set_open(p_restaurant uuid, p_open boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_restaurant_staff(p_restaurant) or public.is_admin()) then
    raise exception 'NOT_ALLOWED';
  end if;
  update public.restaurants set is_open = p_open where id = p_restaurant;
  return p_open;
end;
$$;
grant execute on function public.restaurant_set_open(uuid, boolean) to authenticated;

-- 5. Admin: link an account (by email or phone) to a restaurant ---------------------
create or replace function public.admin_link_restaurant_staff(p_restaurant uuid, p_login text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_name text;
  v_digits text := regexp_replace(coalesce(p_login, ''), '\D', '', 'g');
begin
  if not public.is_admin() then raise exception 'NOT_ALLOWED'; end if;
  select id, full_name into v_id, v_name from public.profiles
   where lower(email) = lower(trim(p_login))
      or (length(v_digits) >= 7 and right(regexp_replace(coalesce(phone_number, ''), '\D', '', 'g'), 8) = right(v_digits, 8))
   order by (lower(email) = lower(trim(p_login))) desc
   limit 1;
  if v_id is null then raise exception 'ACCOUNT_NOT_FOUND'; end if;
  insert into public.restaurant_staff (restaurant_id, profile_id) values (p_restaurant, v_id) on conflict do nothing;
  return jsonb_build_object('profile_id', v_id, 'full_name', v_name);
end;
$$;
grant execute on function public.admin_link_restaurant_staff(uuid, text) to authenticated;

create or replace function public.restaurant_staff_list(p_restaurant uuid)
returns table (profile_id uuid, full_name text, email text, phone_number text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.email, p.phone_number
    from public.restaurant_staff s join public.profiles p on p.id = s.profile_id
   where s.restaurant_id = p_restaurant and public.is_admin()
   order by s.created_at;
$$;
grant execute on function public.restaurant_staff_list(uuid) to authenticated;

-- 6. Each restaurant step → dispatch (on accept) and notifications to everyone ----------
create or replace function public.orders_after_restaurant_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.restaurant_status is not distinct from old.restaurant_status then
    return null;
  end if;
  if new.restaurant_status = 'ACCEPTED' then
    if new.status = 'PENDING' then
      perform public.call_edge_function('dispatch-order', jsonb_build_object('order_id', new.id));
    end if;
    perform public.call_edge_function('notify-status', jsonb_build_object('order_id', new.id, 'status', 'R_ACCEPTED'));
  elsif new.restaurant_status = 'READY' then
    perform public.call_edge_function('notify-status', jsonb_build_object('order_id', new.id, 'status', 'R_READY'));
  end if;
  -- REJECTED: the status change to CANCELLED already notifies everyone (with the reason).
  return null;
end;
$$;
drop trigger if exists orders_restaurant_status_notify on public.orders;
create trigger orders_restaurant_status_notify after update of restaurant_status on public.orders
  for each row execute function public.orders_after_restaurant_status();

-- Realtime: the restaurant's live screen listens to orders (already in the publication for clients).
