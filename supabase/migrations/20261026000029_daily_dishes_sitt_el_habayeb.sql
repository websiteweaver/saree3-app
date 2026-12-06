-- ============================================================================
-- SAREE3 · daily dishes + مطبخ ست الحبايب (Sitt El Habayeb Kitchen)
--
-- Some kitchens cook different meals every day. A dish marked `daily` shows to
-- customers only on the day it's switched on (available_on = today in Beirut);
-- the next morning it disappears by itself. Admins keep a library of dishes and
-- each day tap "On today's menu" for the ones being cooked.
-- Everything else on a menu works as before.
-- ============================================================================

alter table public.menu_items add column if not exists daily boolean not null default false;
alter table public.menu_items add column if not exists available_on date;

create or replace function public.beirut_today()
returns date language sql stable as $$ select (now() at time zone 'Asia/Beirut')::date $$;
grant execute on function public.beirut_today() to anon, authenticated;

-- Customers never see a daily dish that isn't on today's menu (admins see everything).
drop policy if exists "menu_items: visible with their restaurant" on public.menu_items;
create policy "menu_items: visible with their restaurant" on public.menu_items
  for select to anon, authenticated using (
    public.is_admin()
    or (
      exists (select 1 from public.restaurants r where r.id = menu_items.restaurant_id and r.is_active)
      and (not menu_items.daily or menu_items.available_on = public.beirut_today())
    )
  );

-- Admin: put a daily dish on today's menu, or take it off.
create or replace function public.set_dish_today(p_item uuid, p_on boolean)
returns date
language plpgsql security definer set search_path = public as $$
declare d date;
begin
  if not public.is_admin() then
    raise exception 'NOT_ALLOWED';
  end if;
  update public.menu_items
     set available_on = case when p_on then public.beirut_today() end,
         daily = true
   where id = p_item
  returning available_on into d;
  return d;
end;
$$;
revoke all on function public.set_dish_today(uuid, boolean) from public, anon;
grant execute on function public.set_dish_today(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- مطبخ ست الحبايب · home cooking, a new set of dishes every day
-- ---------------------------------------------------------------------------
insert into public.restaurants (slug, kind, name, name_ar, tagline, logo_path, address, lat, lng, is_active, sort)
values ('sitt-el-habayeb', 'restaurant', 'Sitt El Habayeb Kitchen', 'مطبخ ست الحبايب', 'Home cooking · new dishes every day', null,
        'مطبخ ست الحبايب', 33.874336, 35.501160, true, 4)
on conflict (slug) do nothing;

insert into public.restaurant_private (restaurant_id, notify_whatsapp)
select id, '96176862544' from public.restaurants where slug = 'sitt-el-habayeb'
on conflict (restaurant_id) do update set notify_whatsapp = excluded.notify_whatsapp, updated_at = now();

do $$
declare
  r uuid;
  usd bigint;
begin
  select id into r from public.restaurants where slug = 'sitt-el-habayeb';
  if exists (select 1 from public.menu_items where restaurant_id = r) then
    return;  -- already added; manage it from Admin → Restaurants & menus
  end if;
  select usd_rate_lbp into usd from public.app_settings where id = 1;
  usd := coalesce(usd, 89500);

  -- Today's dishes (from the flyer). "650 L.B" = 650,000 LBP; "$10" at today's dollar rate.
  insert into public.menu_items (restaurant_id, category, category_en, name, name_en, description, price_lbp, sort, daily, available_on) values
  (r, 'أطباق اليوم', 'Today''s dishes', 'كوسا ورق عنب', 'Stuffed Zucchini & Vine Leaves', null, 650000, 101, true, public.beirut_today()),
  (r, 'أطباق اليوم', 'Today''s dishes', 'ورق عنب باللحمة', 'Vine Leaves with Meat', null, 750000, 102, true, public.beirut_today()),
  (r, 'أطباق اليوم', 'Today''s dishes', 'فوارخ', 'Fawaregh', null, 10 * usd, 103, true, public.beirut_today()),
  (r, 'أطباق اليوم', 'Today''s dishes', 'صحن ست الحبايب', 'Sitt El Habayeb Platter', null, 13 * usd, 104, true, public.beirut_today()),
  (r, 'أطباق اليوم', 'Today''s dishes', 'لوبيا باللحمة', 'Green Beans with Meat', 'مع رز', 650000, 105, true, public.beirut_today()),
  (r, 'أطباق اليوم', 'Today''s dishes', 'يخنة بطاطا', 'Potato Stew', 'مع رز', 600000, 106, true, public.beirut_today()),
  (r, 'أطباق اليوم', 'Today''s dishes', 'شيكوفتا', 'Chikofta', null, 400000, 107, true, public.beirut_today());

  -- Appetizers: always on the menu.
  insert into public.menu_items (restaurant_id, category, category_en, name, name_en, description, price_lbp, sort) values
  (r, 'مقبلات', 'Appetizers', 'بطاطا حرة', 'Batata Harra', null, 300000, 201),
  (r, 'مقبلات', 'Appetizers', 'هندبة', 'Hindbeh', null, 300000, 202),
  (r, 'مقبلات', 'Appetizers', 'مغمور', 'Maghmour', null, 300000, 203);
end $$;
