-- ============================================================================
-- SAREE3 · menu photos + third restaurant: يا ليل يا عين (Ya Leil Ya Ein)
-- Photos live in the public 'restaurants' bucket. Upload the folders in
-- store-assets/restaurants-bucket/ (crackers/, yaleil/) into that bucket.
-- ============================================================================
alter table public.menu_items add column if not exists image_path text;

-- Crackers: one photo per section, cut from its own menu.
update public.menu_items m set image_path = 'crackers/items/' || case m.category
    when 'سندويش' then 'sandwich' when 'برغر' then 'burger' when 'تورتيلا' then 'tortilla'
    when 'وجبات' then 'meal' when 'مقبلات' then 'sides' when 'مرطبات' then 'drinks' end || '.jpg'
  from public.restaurants r
 where r.id = m.restaurant_id and r.slug = 'crackers' and m.image_path is null;

-- Ya Leil Ya Ein — Hamra main street, by Sandwich w Noss. No phone stored.
-- Hidden until an admin sets its map pin (Admin → Restaurants & menus).
-- From their menu: any home-cooked dish can be ordered for 4 plates or more.
insert into public.restaurants (slug, kind, name, name_ar, tagline, logo_path, address, lat, lng, is_active, sort)
values ('yaleil', 'restaurant', 'Ya Leil Ya Ein', 'يا ليل يا عين', 'Restaurant & Kitchen', 'yaleil/logo.jpg',
        'شارع الحمرا الرئيسي، مفرق ساندويش ونص', 33.895763, 35.478953, false, 3)
on conflict (slug) do update set lat = excluded.lat, lng = excluded.lng;

do $$
declare r uuid;
begin
  select id into r from public.restaurants where slug = 'yaleil';
  if exists (select 1 from public.menu_items where restaurant_id = r) then return; end if;
  insert into public.menu_items (restaurant_id, category, category_en, name, name_en, description, price_lbp, sort, image_path) values
  (r, 'سناك ساندويشات', 'Sandwiches', 'فاهيتا', null, null, 600000, 101, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'فيلادلفيا', null, null, 650000, 102, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'تشكن ساب', null, null, 500000, 103, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'فرانسيسكو', null, null, 500000, 104, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'برغر لحمة', null, null, 500000, 105, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'تشكن برغر', null, null, 400000, 106, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'تشيز برغر', null, null, 600000, 107, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'برغر مع بيض', null, null, 600000, 108, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'اسكلوب', null, null, 500000, 109, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'زنجر', null, null, 600000, 110, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'كريسبي', null, null, 500000, 111, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'دجاج', null, null, 350000, 112, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'طاووق', null, null, 450000, 113, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'قريدس', null, null, 550000, 114, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'سودة دجاج', null, null, 350000, 115, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'روستو', null, null, 650000, 116, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'بطاطا مقلية', null, null, 300000, 117, 'yaleil/items/sandwich.jpg'),
  (r, 'سناك ساندويشات', 'Sandwiches', 'شاورما دجاج عالغريل', null, null, 350000, 118, 'yaleil/items/sandwich.jpg'),
  (r, 'الترويقة', 'Breakfast', 'فول', null, null, 450000, 201, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'بليلة', null, null, 450000, 202, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'مسبحة', null, null, 550000, 203, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'فتة لبن', null, null, 800000, 204, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'فتة لحمة', null, null, 1100000, 205, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'حمص بلحمة', null, null, 800000, 206, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'بيض بلحمة', null, null, 700000, 207, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'لبنة', null, null, 350000, 208, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'جبنة بلدية', null, null, 400000, 209, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'حلوم', null, null, 450000, 210, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'بيض مقلي', null, null, 400000, 211, 'yaleil/items/breakfast.jpg'),
  (r, 'الترويقة', 'Breakfast', 'بيض عيون', null, null, 400000, 212, 'yaleil/items/breakfast.jpg'),
  (r, 'الطبخ', 'Home cooking', 'خروف محشي', null, null, 1100000, 301, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'دجاج محشي', null, null, 1000000, 302, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'كبسة لحمة', null, null, 1100000, 303, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'كبسة دجاج', null, null, 1000000, 304, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'ملوخية لحمة', null, null, 1100000, 305, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'ملوخية دجاج', null, null, 1000000, 306, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'كوسا فوارغ ورق عنب', null, null, 1300000, 307, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'رز مع قريدس', null, null, 1350000, 308, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'بامية ورز', null, null, 1200000, 309, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'لبن امو مع رز أبيض', null, null, 1200000, 310, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'وجبة مندي دجاج', null, null, 750000, 311, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'وجبة مندي مع نص فروج وسلطة', null, null, 1050000, 312, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'وجبة مندي لحمة', null, null, 1100000, 313, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'كبة باللبن', null, null, 1300000, 314, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'كوسا باللبن', null, null, 1000000, 315, 'yaleil/items/cooking.jpg'),
  (r, 'الطبخ', 'Home cooking', 'شيش برك', null, null, 1300000, 316, 'yaleil/items/cooking.jpg'),
  (r, 'الصحون', 'Plates', 'صحن قريدس', null, null, 1350000, 401, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'فيليه سمك مشوي', null, null, 1400000, 402, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'فيليه مشوي', null, null, 1750000, 403, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'فيليه مينيون', null, null, 1750000, 404, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'ستيك مشوي', null, null, 1750000, 405, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'ستيك بوافر', null, null, 1750000, 406, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'تشكن برست', null, null, 1450000, 407, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'جوانح بروفنسال', null, null, 850000, 408, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'نص بانيه', null, null, 950000, 409, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'فوارغ سادة', null, null, 1400000, 410, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'كوسا سادة', null, null, 1250000, 411, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'ورق عنب بلحمة سادة', null, null, 1250000, 412, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'بطاطا مقلية صغير', null, null, 350000, 413, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'بطاطا مقلية كبير', null, null, 600000, 414, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'صحن شاورما دجاج', null, null, 850000, 415, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'فتايل فطر وبصل', null, null, 1250000, 416, 'yaleil/items/plates.jpg'),
  (r, 'الصحون', 'Plates', 'كيلو قريدس مشوي او بانيه', null, null, 3500000, 417, 'yaleil/items/plates.jpg'),
  (r, 'السلطة', 'Salads', 'سلطة عربية', null, null, 400000, 501, 'yaleil/items/salad.jpg'),
  (r, 'السلطة', 'Salads', 'فتوش', null, null, 500000, 502, 'yaleil/items/salad.jpg'),
  (r, 'السلطة', 'Salads', 'تبولة', null, null, 500000, 503, 'yaleil/items/salad.jpg'),
  (r, 'السلطة', 'Salads', 'سلطة سيزر', null, null, 900000, 504, 'yaleil/items/salad.jpg'),
  (r, 'السلطة', 'Salads', 'سلطة تونة', null, null, 900000, 505, 'yaleil/items/salad.jpg'),
  (r, 'السلطة', 'Salads', 'صحن لبن', null, null, 300000, 506, 'yaleil/items/salad.jpg'),
  (r, 'السلطة', 'Salads', 'لبن بخيار', null, null, 500000, 507, 'yaleil/items/salad.jpg'),
  (r, 'المشروبات', 'Drinks', 'قهوة', null, null, 200000, 601, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'شاي', null, null, 200000, 602, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'شاي اخضر', null, null, 200000, 603, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'نسكافيه', null, null, 200000, 604, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'كابتشينو', null, null, 200000, 605, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'مرطبات', null, null, 120000, 606, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'لبن عيران', null, null, 120000, 607, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'عصير ليمون فرش', null, null, 300000, 608, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'مي صغير', null, null, 50000, 609, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'مي كبير', null, null, 100000, 610, 'yaleil/items/drinks.jpg'),
  (r, 'المشروبات', 'Drinks', 'أركيلة مع مشروب ساخن', null, null, 500000, 611, 'yaleil/items/drinks.jpg');
end $$;
