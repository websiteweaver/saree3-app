-- ============================================================================
-- مطبخ ست الحبايب · Friday 30 October menu (sent ahead, shows from midnight).
-- Names written correctly (the flyer had بططا حرة, شيكوفتا, قبوات 1).
-- Upload these photos first to Storage → restaurants → sitt-el-habayeb/items/ :
--   fawaregh-ghanam.jpg, qibwat.jpg, lisanat.jpg, maqadem.jpg, ras-nifa.jpg
-- The appetizers already have their photos.
-- ============================================================================
do $$
declare
  rid uuid;
  m record;
  hit uuid;
  s int;
  thu constant date := '2026-10-30'; -- Friday
begin
  select id into rid from public.restaurants where slug = 'sitt-el-habayeb';
  if rid is null then return; end if;
  select coalesce(max(sort), 100) + 1 into s from public.menu_items where restaurant_id = rid;

  -- Dishes on today's menu that were set through next_available_on keep today:
  -- that column now holds Thursday.
  update public.menu_items
     set available_on = next_available_on
   where restaurant_id = rid and next_available_on = public.beirut_today()
     and next_available_on < thu;

  for m in
    select * from (values
      ('main', 'فوارغ غنم',               'Stuffed Lamb Intestines (Fawaregh)', 900000, 'fawaregh-ghanam.jpg'),
      ('main', 'قبوات',                   'Stuffed Lamb Qibbawat',         350000, 'qibwat.jpg'),
      ('main', 'لسانات',                  'Lamb Tongues',                  750000, 'lisanat.jpg'),
      ('main', 'مقادم',                   'Lamb Trotters (Maqadem)',       700000, 'maqadem.jpg'),
      ('main', 'راس نيفة',                'Lamb Head (Ras Nifa)',          950000, 'ras-nifa.jpg'),
      ('app',  'لوبيا بزيت',              'Green Beans in Oil',            300000, null),
      ('app',  'مغمور',                   'Maghmour',                      300000, null),
      ('app',  'بطاطا حرة',               'Batata Harra',                  300000, null),
      ('app',  'هندبة',                   'Hindbeh',                       300000, null),
      ('app',  'تشيكوفتا',                'Chikofta',                      400000, null)
    ) v(section, name, name_en, price, file)
  loop
    select id into hit from public.menu_items
     where restaurant_id = rid and daily and public.dish_key(name) = public.dish_key(m.name)
     limit 1;
    if hit is null then
      insert into public.menu_items (restaurant_id, category, category_en, name, name_en, price_lbp, sort, daily, is_available, next_available_on, image_path)
      values (rid,
              case when m.section = 'app' then 'مقبلات' else 'أطباق اليوم' end,
              case when m.section = 'app' then 'Appetizers' else 'Today''s dishes' end,
              m.name, m.name_en, m.price, s, true, true, thu,
              case when m.file is not null then 'sitt-el-habayeb/items/' || m.file end);
      s := s + 1;
    else
      update public.menu_items
         set name = m.name, name_en = m.name_en, price_lbp = m.price,
             daily = true, is_available = true, next_available_on = thu,
             category = case when m.section = 'app' then 'مقبلات' else 'أطباق اليوم' end,
             category_en = case when m.section = 'app' then 'Appetizers' else 'Today''s dishes' end,
             image_path = coalesce(case when m.file is not null then 'sitt-el-habayeb/items/' || m.file end, image_path)
       where id = hit;
    end if;
  end loop;
end $$;
