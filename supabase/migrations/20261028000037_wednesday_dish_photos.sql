-- مطبخ ست الحبايب · photos for the Wednesday dishes the flyer had no picture of
-- (and nicer ones for okra and maghmous). Upload these first to
-- Storage → restaurants → sitt-el-habayeb/items/ :
--   moghrabieh.jpg, moghrabieh-hindieh.jpg, loubieh-zeit.jpg, bamieh-zeit.jpg, maghmous-bowl.jpg
with r as (select id from public.restaurants where slug = 'sitt-el-habayeb'),
p(name_en, file) as (
  values
    ('Moghrabieh',              'moghrabieh.jpg'),
    ('Indian-style Moghrabieh', 'moghrabieh-hindieh.jpg'),
    ('Green Beans in Oil',      'loubieh-zeit.jpg'),
    ('Okra in Oil',             'bamieh-zeit.jpg'),
    ('Maghmous',                'maghmous-bowl.jpg')
)
update public.menu_items m
   set image_path = 'sitt-el-habayeb/items/' || p.file
  from r, p
 where m.restaurant_id = r.id and m.daily and m.name_en = p.name_en;
