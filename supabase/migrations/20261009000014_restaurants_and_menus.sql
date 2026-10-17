-- ============================================================================
-- SAREE3 · restaurants and menus
--
-- Customers open a restaurant, add items to a basket and the app fills in a
-- normal shop order (STORE_ORDER): the restaurant is the pickup, the items go in
-- the notes and the basket total is the goods amount. The captain pays the
-- restaurant and the customer pays the captain, like any shop order.
--
-- Only admins add or edit restaurants. A restaurant here has NO phone or email:
-- the customer only ever sees its name, logo, area and menu.
-- ============================================================================

create table if not exists public.restaurants (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,                 -- 'crackers'
  name         text not null,                        -- shown in English
  name_ar      text not null,                        -- shown in Arabic
  tagline      text,                                 -- 'Snack & Grill'
  logo_path    text,                                 -- path in the public 'restaurants' bucket
  address      text,                                 -- what the captain sees as the pickup
  lat          numeric(9, 6),
  lng          numeric(9, 6),
  is_active    boolean not null default false,       -- hidden from customers until switched on
  sort         int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.menu_items (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  category       text not null,                      -- Arabic section name: 'سندويش'
  category_en    text,                               -- 'Sandwiches'
  name           text not null,                      -- Arabic: 'كريسبي'
  name_en        text,                               -- 'Crispy'
  description    text,                               -- what's inside, Arabic
  price_lbp      bigint not null check (price_lbp >= 0),
  is_available   boolean not null default true,      -- off = sold out today
  sort           int not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists menu_items_restaurant_idx on public.menu_items (restaurant_id, sort);

alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;

drop policy if exists "restaurants: active visible to all" on public.restaurants;
create policy "restaurants: active visible to all" on public.restaurants
  for select to anon, authenticated using (is_active or public.is_admin());
drop policy if exists "restaurants: admin writes" on public.restaurants;
create policy "restaurants: admin writes" on public.restaurants
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "menu_items: visible with their restaurant" on public.menu_items;
create policy "menu_items: visible with their restaurant" on public.menu_items
  for select to anon, authenticated using (
    public.is_admin()
    or exists (select 1 from public.restaurants r where r.id = menu_items.restaurant_id and r.is_active)
  );
drop policy if exists "menu_items: admin writes" on public.menu_items;
create policy "menu_items: admin writes" on public.menu_items
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.restaurants_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists restaurants_touch on public.restaurants;
create trigger restaurants_touch before update on public.restaurants
  for each row execute function public.restaurants_touch();

-- Logos: a public bucket (logos aren't private), only admins upload.
insert into storage.buckets (id, name, public) values ('restaurants', 'restaurants', true) on conflict do nothing;
drop policy if exists "restaurants bucket: admin uploads" on storage.objects;
create policy "restaurants bucket: admin uploads" on storage.objects
  for insert to authenticated with check (bucket_id = 'restaurants' and public.is_admin());
drop policy if exists "restaurants bucket: admin updates" on storage.objects;
create policy "restaurants bucket: admin updates" on storage.objects
  for update to authenticated using (bucket_id = 'restaurants' and public.is_admin());
drop policy if exists "restaurants bucket: admin deletes" on storage.objects;
create policy "restaurants bucket: admin deletes" on storage.objects
  for delete to authenticated using (bucket_id = 'restaurants' and public.is_admin());

-- ---------------------------------------------------------------------------
-- The first restaurant: Crackers — Snack & Grill.
-- Hidden (is_active = false) until an admin sets its location in the app.
-- ---------------------------------------------------------------------------
insert into public.restaurants (slug, name, name_ar, tagline, logo_path, is_active, sort)
values ('crackers', 'Crackers', 'كراكرز', 'Snack & Grill', 'crackers/logo.png', false, 1)
on conflict (slug) do nothing;

do $$
declare r uuid;
begin
  select id into r from public.restaurants where slug = 'crackers';
  if exists (select 1 from public.menu_items where restaurant_id = r) then
    return;  -- already seeded; edit prices from the admin screen
  end if;

  insert into public.menu_items (restaurant_id, category, category_en, name, name_en, description, price_lbp, sort) values
  -- سندويش
  (r, 'سندويش', 'Sandwiches', 'كراكرز', 'Crackers', 'كريسبي - حبش - بيبروني - جبنة - خس - ذرة - مايونيز', 550000, 101),
  (r, 'سندويش', 'Sandwiches', 'كريسبي', 'Crispy', 'توم - كوكتيل صوص - سلطة ملفوف - بطاطا - كبيس', 350000, 102),
  (r, 'سندويش', 'Sandwiches', 'فاهيتا', 'Fajita', 'دجاج - جبنة - فليفلة - بصل - ذرة - افوكا صوص', 400000, 103),
  (r, 'سندويش', 'Sandwiches', 'تشكن ساب', 'Chicken Sub', 'دجاج - خس - كبيس - مايونيز - توم - صوص', 400000, 104),
  (r, 'سندويش', 'Sandwiches', 'فرنسيسكو', 'Francisco', 'دجاج - خس - مايونيز - ذرة - صويا صوص', 400000, 105),
  (r, 'سندويش', 'Sandwiches', 'اسكالوب', 'Escalope', 'دجاج - سلطة ملفوف - توم - كاتشاب - كبيس', 350000, 106),
  (r, 'سندويش', 'Sandwiches', 'طاووق', 'Taouk', 'دجاج - توم - بطاطا - سلطة ملفوف - كاتشاب - كبيس', 350000, 107),
  (r, 'سندويش', 'Sandwiches', 'بطاطا', 'Fries Sandwich', 'توم - كاتشاب - سلطة ملفوف - كبيس', 200000, 108),
  -- برغر
  (r, 'برغر', 'Burgers', 'ليبانيز', 'Lebanese', 'بطاطا - سلطة ملفوف - كاتشاب', 400000, 201),
  (r, 'برغر', 'Burgers', 'اميريكان', 'American', 'خس - كبيس - بندورة - بصل - صوص كوكتيل', 400000, 202),
  (r, 'برغر', 'Burgers', 'زنجر', 'Zinger', 'خس - كبيس - مايونيز - صوص تارتار', 400000, 203),
  (r, 'برغر', 'Burgers', 'زنجر موزاريلا', 'Zinger Mozzarella', 'موزاريلا مقلية - خس - كبيس - صوص تارتار', 500000, 204),
  (r, 'برغر', 'Burgers', 'زنجر موزاريلا وحبش', 'Zinger Mozzarella & Turkey', 'موزاريلا مقلية - حبش - كبيس - مايونيز - صوص تارتار', 600000, 205),
  (r, 'برغر', 'Burgers', 'تشكن برست', 'Chicken Breast', 'صدر دجاج مشوي - خس - كبيس - بندورة - صوص كوكتيل', 400000, 206),
  (r, 'برغر', 'Burgers', 'تشكن برست موزاريلا', 'Chicken Breast Mozzarella', 'صدر دجاج مشوي - موزاريلا مقلية - خس - كبيس - بندورة - صوص كوكتيل', 500000, 207),
  (r, 'برغر', 'Burgers', 'ماجيك برغر', 'Magic Burger', 'لحمة - تشبس - باربكيو - تشدر - خس - هالابينو', 500000, 208),
  (r, 'برغر', 'Burgers', 'موزاريلا بيف برغر', 'Mozzarella Beef Burger', 'لحمة - موزاريلا مقلية - خس - كبيس - بندورة - صوص كوكتيل', 500000, 209),
  (r, 'برغر', 'Burgers', 'كينغ برغر', 'King Burger', 'اسكالوب مغطسة بالباربكيو - موزاريلا مقلية - تشبس - خس - كبيس - بندورة - صوص كوكتيل', 550000, 210),
  -- تورتيلا
  (r, 'تورتيلا', 'Tortilla', 'كرانشي', 'Crunchy', 'كريسبي - تشبس - باربكيو - تشدر', 450000, 301),
  (r, 'تورتيلا', 'Tortilla', 'دراغون', 'Dragon', 'اسكالوب - تشبس - باربكيو - تشدر - افوكا', 450000, 302),
  (r, 'تورتيلا', 'Tortilla', 'فاهيتا', 'Fajita', 'دجاج - جبنة - فليفلة - بصل - ذرة - افوكا صوص', 450000, 303),
  -- وجبات
  (r, 'وجبات', 'Meals', 'وجبة كريسبي', 'Crispy Meal', '5 قطع - بطاطا - سلطة ملفوف - كبيس - كوكتيل صوص', 650000, 401),
  (r, 'وجبات', 'Meals', 'وجبة اسكالوب', 'Escalope Meal', '2 قطع - بطاطا - سلطة ملفوف - كبيس - توم', 650000, 402),
  (r, 'وجبات', 'Meals', 'وجبة طاووق', 'Taouk Meal', 'بطاطا - سلطة ملفوف - كبيس - توم', 650000, 403),
  -- مقبلات
  (r, 'مقبلات', 'Sides', 'علبة بطاطا', 'Fries Box', null, 200000, 501),
  (r, 'مقبلات', 'Sides', 'ودجز', 'Wedges', null, 250000, 502),
  (r, 'مقبلات', 'Sides', 'صحن بطاطا كبير', 'Large Fries Plate', null, 450000, 503),
  (r, 'مقبلات', 'Sides', 'موزاريلا ستكس', 'Mozzarella Sticks', null, 300000, 504),
  (r, 'مقبلات', 'Sides', 'دايناميك', 'Dynamic', null, 500000, 505),
  -- مرطبات
  (r, 'مرطبات', 'Drinks', 'بيبسي', 'Pepsi', null, 100000, 601),
  (r, 'مرطبات', 'Drinks', 'ميرندا', 'Mirinda', null, 100000, 602),
  (r, 'مرطبات', 'Drinks', 'سفن اب', '7UP', null, 100000, 603),
  (r, 'مرطبات', 'Drinks', 'لبن', 'Laban', null, 100000, 604);
end $$;
