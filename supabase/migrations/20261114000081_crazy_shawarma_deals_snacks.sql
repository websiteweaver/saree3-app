-- Crazy Shawarma: deals + snack sandwiches from the second paper menu. Same rule as the shawarma:
-- restaurant price + 100,000 (shown crossed out), and the customer pays restaurant price × 0.75 + 100,000.
insert into public.menu_items (restaurant_id, category, category_en, name, name_en, price_lbp, compare_lbp, sort)
select '63c2cb14-9d9d-41de-82b4-671c381b89fc', v.cat, v.cat_en, v.name, v.name_en, v.price, v.compare, v.sort
  from (values
    ('عروض', 'Deals', 'كيلو شاورما دجاج + توم وكبيس وبطاطا', '1 kg chicken shawarma + garlic, pickles & fries', 775000, 1000000, 20),
    ('عروض', 'Deals', 'كومبو: أي وجبة + بطاطا + بيبسي', 'Combo: any meal + fries + Pepsi', 362500, 450000, 21),
    ('سندويشات سناك', 'Snack sandwiches', 'تشيكن برغر', 'Chicken burger', 250000, 300000, 22),
    ('سندويشات سناك', 'Snack sandwiches', 'همبرغر لحمة', 'Beef burger', 250000, 300000, 23),
    ('سندويشات سناك', 'Snack sandwiches', 'فتايل', 'Fatayel (chicken strips)', 250000, 300000, 24),
    ('سندويشات سناك', 'Snack sandwiches', 'زينغر', 'Zinger', 250000, 300000, 25),
    ('سندويشات سناك', 'Snack sandwiches', 'كرسبي', 'Crispy', 250000, 300000, 26),
    ('سندويشات سناك', 'Snack sandwiches', 'طاووق', 'Taouk', 250000, 300000, 27),
    ('سندويشات سناك', 'Snack sandwiches', 'فاهيتا', 'Fajita', 250000, 300000, 28),
    ('سندويشات سناك', 'Snack sandwiches', 'فرنسيسكو', 'Francisco', 250000, 300000, 29),
    ('سندويشات سناك', 'Snack sandwiches', 'كفتة', 'Kafta', 250000, 300000, 30),
    ('سندويشات سناك', 'Snack sandwiches', 'تشيكن ساب', 'Chicken sub', 250000, 300000, 31),
    ('سندويشات سناك', 'Snack sandwiches', 'دجاج عالفحم', 'Charcoal chicken', 250000, 300000, 32)
  ) as v(cat, cat_en, name, name_en, price, compare, sort)
 where exists (select 1 from public.restaurants where id = '63c2cb14-9d9d-41de-82b4-671c381b89fc')
   and not exists (select 1 from public.menu_items m where m.restaurant_id = '63c2cb14-9d9d-41de-82b4-671c381b89fc' and m.name = v.name);
