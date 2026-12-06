-- ============================================================================
-- SAREE3 · daily menus a day ahead + every dish follows the menu
--
-- 1. A kitchen often sends tomorrow's menu the evening before. A daily dish now has
--    two dates: available_on (today's menu) and next_available_on (tomorrow's menu,
--    sent ahead). A dish shows when either date is today, so a dish that is on both
--    today's and tomorrow's menu stays on, and tomorrow's dishes appear by themselves
--    at midnight.
-- 2. مطبخ ست الحبايب changes its appetizers every day too, so they follow the menu
--    like the main dishes (and keep their photos).
-- 3. Its address, and the menus for Tuesday 27 and Wednesday 28 October 2026.
-- ============================================================================

alter table public.menu_items add column if not exists next_available_on date;

drop policy if exists "menu_items: visible with their restaurant" on public.menu_items;
create policy "menu_items: visible with their restaurant" on public.menu_items
  for select to anon, authenticated using (
    public.is_admin()
    or (
      exists (select 1 from public.restaurants r where r.id = menu_items.restaurant_id and r.is_active)
      and (
        not menu_items.daily
        or menu_items.available_on = public.beirut_today()
        or menu_items.next_available_on = public.beirut_today()
      )
    )
  );

-- Admin switch: "off" takes the dish off today's menu whichever date put it there.
create or replace function public.set_dish_today(p_item uuid, p_on boolean)
returns date
language plpgsql security definer set search_path = public as $$
declare d date := public.beirut_today();
begin
  if not public.is_admin() then
    raise exception 'NOT_ALLOWED';
  end if;
  update public.menu_items
     set daily = true,
         available_on = case when p_on then d when available_on = d then null else available_on end,
         next_available_on = case when not p_on and next_available_on = d then null else next_available_on end
   where id = p_item;
  return case when p_on then d end;
end;
$$;
revoke all on function public.set_dish_today(uuid, boolean) from public, anon;
grant execute on function public.set_dish_today(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- مطبخ ست الحبايب
-- ---------------------------------------------------------------------------
update public.restaurants
   set address = 'طريق الجديدة – خلف جامع عمر بن عبد العزيز', updated_at = now()
 where slug = 'sitt-el-habayeb';

do $$
declare
  r uuid;
  -- a menu: day, section (main/app), name, note, price
  m record;
  hit uuid;
  s int;
begin
  select id into r from public.restaurants where slug = 'sitt-el-habayeb';
  if r is null then return; end if;

  -- Appetizers follow the menu from now on. شيكوفتا is spelled تشيكوفتا on the menus.
  update public.menu_items set daily = true where restaurant_id = r and not daily;
  update public.menu_items set name = 'تشيكوفتا', category = 'مقبلات', category_en = 'Appetizers'
   where restaurant_id = r and name = 'شيكوفتا';

  -- Clear both days, then put each menu on its day.
  update public.menu_items
     set available_on = case when available_on in ('2026-10-27', '2026-10-28') then null else available_on end,
         next_available_on = case when next_available_on in ('2026-10-27', '2026-10-28') then null else next_available_on end
   where restaurant_id = r;

  select coalesce(max(sort), 100) + 1 into s from public.menu_items where restaurant_id = r;

  for m in
    select * from (values
      -- Tuesday 27 October
      ('2026-10-27'::date, 'main', 'رز باللحمة', 'Rice with Meat', 'مع سلطة أو لبن', 700000),
      ('2026-10-27', 'main', 'رز بالدجاج', 'Rice with Chicken', 'مع سلطة أو لبن', 650000),
      ('2026-10-27', 'main', 'ملوخية ورز', 'Mloukhieh with Rice', null, 700000),
      ('2026-10-27', 'main', 'بامية ورز', 'Okra with Rice', null, 700000),
      ('2026-10-27', 'main', 'رز برياني ودقوس', 'Biryani Rice with Daqqous', null, 650000),
      ('2026-10-27', 'app', 'هندبة', 'Hindbeh', null, 300000),
      ('2026-10-27', 'app', 'مغمور', 'Maghmour', null, 300000),
      ('2026-10-27', 'app', 'ورق عنب بزيت', 'Vine Leaves in Oil', null, 300000),
      ('2026-10-27', 'app', 'بطاطا حرة', 'Batata Harra', null, 300000),
      ('2026-10-27', 'app', 'تشيكوفتا', 'Chikofta', null, 400000),
      -- Wednesday 28 October
      ('2026-10-28', 'main', 'مغربية', 'Moghrabieh', null, 700000),
      ('2026-10-28', 'main', 'قريدس بكريمة ورز أبيض', 'Creamy Shrimp with White Rice', null, 800000),
      ('2026-10-28', 'main', 'فخاد بالفرن مع بطاطا', 'Oven Chicken Thighs with Potatoes', null, 650000),
      ('2026-10-28', 'main', 'فوتشيني واسكالوب', 'Fettuccine and Escalope', null, 800000),
      ('2026-10-28', 'app', 'مغربية هندية', 'Indian-style Moghrabieh', null, 300000),
      ('2026-10-28', 'app', 'لوبيا بزيت', 'Green Beans in Oil', null, 300000),
      ('2026-10-28', 'app', 'بامية بزيت', 'Okra in Oil', null, 300000),
      ('2026-10-28', 'app', 'بطاطا حرة', 'Batata Harra', null, 300000),
      ('2026-10-28', 'app', 'مغمس', 'Mghammas', null, 300000)
    ) v(day, section, name, name_en, note, price)
  loop
    select id into hit from public.menu_items where restaurant_id = r and name = m.name limit 1;
    if hit is null then
      insert into public.menu_items (restaurant_id, category, category_en, name, name_en, description, price_lbp, sort, daily)
      values (r,
              case when m.section = 'app' then 'مقبلات' else 'أطباق اليوم' end,
              case when m.section = 'app' then 'Appetizers' else 'Today''s dishes' end,
              m.name, m.name_en, m.note, m.price, s, true)
      returning id into hit;
      s := s + 1;
    else
      update public.menu_items
         set price_lbp = m.price, daily = true, is_available = true,
             description = coalesce(m.note, description)
       where id = hit;
    end if;
    if m.day = '2026-10-27' then
      update public.menu_items set available_on = m.day where id = hit;
    else
      update public.menu_items set next_available_on = m.day where id = hit;
    end if;
  end loop;
end $$;
