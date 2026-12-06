-- ============================================================================
-- مطبخ ست الحبايب · Wednesday menu, second fix.
-- Three dishes were read wrong in Arabic too, so 034 couldn't find them by name.
-- They're found here by their wrong English name and get the right name + photo.
-- (Photos uploaded with 034: shrimp-cream-rice.jpg, okra-zeit.jpg, maghmous.jpg.)
-- ============================================================================

with r as (select id from public.restaurants where slug = 'sitt-el-habayeb'),
fix(wrong_en, name_ar, name_en, file) as (
  values
    ('kofta with cream',      'قريدس بكريمة و رز أبيض', 'Creamy Shrimp with White Rice', 'shrimp-cream-rice.jpg'),
    ('sweet potato with oil', 'بامية بزيت',             'Okra in Oil',                   'okra-zeit.jpg'),
    ('roasted chickpeas',     'مغمس',                   'Maghmous',                      'maghmous.jpg')
)
update public.menu_items m
   set name = case
         -- keep the old Arabic name if the right one is already taken by another dish
         when exists (select 1 from public.menu_items o
                       where o.restaurant_id = m.restaurant_id and o.daily and o.id <> m.id
                         and public.dish_key(o.name) = public.dish_key(f.name_ar))
         then m.name else f.name_ar end,
       name_en = f.name_en,
       image_path = 'sitt-el-habayeb/items/' || f.file
  from r, fix f
 where m.restaurant_id = r.id
   and m.daily
   and lower(btrim(m.name_en)) = f.wrong_en;

-- Check:
-- select name, name_en, image_path from public.menu_items m
--   join public.restaurants r on r.id = m.restaurant_id
--  where r.slug = 'sitt-el-habayeb' and public.beirut_today() in (m.available_on, m.next_available_on);
