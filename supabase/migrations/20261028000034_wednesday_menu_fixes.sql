-- ============================================================================
-- مطبخ ست الحبايب · Wednesday menu: right English names, right photos.
--
-- The automatic reading translated some dishes wrongly (قريدس = shrimp, not
-- kofta; مغربية = moghrabieh, not "Moroccan"; بامية = okra) and cut the wrong
-- photo for some dishes. Upload these files first to
-- Storage → restaurants → sitt-el-habayeb/items/ :
--   shrimp-cream-rice.jpg, fettuccine-escalope.jpg, oven-chicken-thighs.jpg,
--   okra-zeit.jpg, maghmous.jpg
-- The flyer has no photo of the مغربية, so its wrong photo is removed.
-- ============================================================================

with r as (select id from public.restaurants where slug = 'sitt-el-habayeb'),
fix(pattern, not_pattern, name_en, file, clear_photo) as (
  values
    ('مغربي%هندي%',   null,       'Indian-style Moghrabieh',        null,                       false),
    ('مغربي%',        '%هندي%',   'Moghrabieh',                     null,                       true),
    ('قريدس%',        null,       'Creamy Shrimp with White Rice',  'shrimp-cream-rice.jpg',    false),
    ('فخاد%',         null,       'Oven Chicken Thighs with Potatoes', 'oven-chicken-thighs.jpg', false),
    ('%اسكالوب%',     null,       'Fettuccine with Escalope',       'fettuccine-escalope.jpg',  false),
    ('بامي%',         null,       'Okra in Oil',                    'okra-zeit.jpg',            false),
    ('لوبي%زيت%',     null,       'Green Beans in Oil',             null,                       false),
    ('مغمس%',         null,       'Maghmous',                       'maghmous.jpg',             false)
)
update public.menu_items m
   set name_en = f.name_en,
       image_path = case
         when f.file is not null then 'sitt-el-habayeb/items/' || f.file
         when f.clear_photo then null
         else m.image_path
       end
  from r, fix f
 where m.restaurant_id = r.id
   and m.daily
   and m.name like f.pattern
   and (f.not_pattern is null or m.name not like f.not_pattern);

-- Appetizers in one section.
update public.menu_items m
   set category = 'مقبلات', category_en = 'Appetizers'
  from public.restaurants r
 where r.slug = 'sitt-el-habayeb' and m.restaurant_id = r.id and m.daily
   and m.price_lbp = 300000;

-- Check:
-- select name, name_en, category_en, image_path from public.menu_items m
--   join public.restaurants r on r.id = m.restaurant_id
--  where r.slug = 'sitt-el-habayeb' and public.beirut_today() in (m.available_on, m.next_available_on);
