-- ============================================================================
-- مطبخ ست الحبايب · Thursday 29 October menu (sent ahead, shows from midnight).
-- Names written correctly (the flyer had لبن امو رز, شاوارما, ايبض, حرك).
-- Upload these photos first to Storage → restaurants → sitt-el-habayeb/items/ :
--   laban-immo.jpg, mehshi-mshakkal.jpg, fasoulia-riz.jpg,
--   kebbeh-labanieh.jpg, shawarma-djej.jpg
-- The appetizers already have their photos.
-- ============================================================================
do $$
declare
  rid uuid;
  m record;
  hit uuid;
  s int;
  thu constant date := '2026-10-29';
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
      ('main', 'لبن أمّو ورز',            'Laban Immo with Rice',         700000, 'laban-immo.jpg'),
      ('main', 'محاشي مشكّلة',            'Mixed Stuffed Vegetables',     700000, 'mehshi-mshakkal.jpg'),
      ('main', 'فاصوليا ورز',             'Fasoulia with Rice',           650000, 'fasoulia-riz.jpg'),
      ('main', 'كبة باللبن ورز',          'Kibbeh Labanieh with Rice',    700000, 'kebbeh-labanieh.jpg'),
      ('main', 'شاورما دجاج ورز أبيض',    'Chicken Shawarma with White Rice', 700000, 'shawarma-djej.jpg'),
      ('app',  'تشيكوفتا',                'Chikofta',                     400000, null),
      ('app',  'مغمور',                   'Maghmour',                     300000, null),
      ('app',  'بطاطا حرة',               'Batata Harra',                 300000, null),
      ('app',  'هندبة',                   'Hindbeh',                      300000, null)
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
