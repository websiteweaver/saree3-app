-- Crazy Shawarma: menu from the paper menu, each price + 100,000 L.L (the menu's prices are in thousands).
-- Its slug was empty (photos and offer videos are stored under it), so it gets one.
update public.restaurants set slug = 'crazy-shawarma'
 where id = '63c2cb14-9d9d-41de-82b4-671c381b89fc' and coalesce(slug, '') = '';

delete from public.menu_items where restaurant_id = '63c2cb14-9d9d-41de-82b4-671c381b89fc';
insert into public.menu_items (restaurant_id, category, category_en, name, name_en, price_lbp, sort)
select '63c2cb14-9d9d-41de-82b4-671c381b89fc', v.cat, v.cat_en, v.name, v.name_en, v.price, v.sort
  from (values
    ('شاورما دجاج', 'Chicken shawarma', 'شاورما دجاج وسط',   'Chicken shawarma – medium', 250000, 1),
    ('شاورما دجاج', 'Chicken shawarma', 'شاورما دجاج كبير',  'Chicken shawarma – large',  300000, 2),
    ('شاورما دجاج', 'Chicken shawarma', 'شاورما دجاج صاروخ', 'Chicken shawarma – rocket', 400000, 3),
    ('شاورما لحمة', 'Meat shawarma',    'شاورما لحمة صغير',  'Meat shawarma – small',     250000, 4),
    ('شاورما لحمة', 'Meat shawarma',    'شاورما لحمة وسط',   'Meat shawarma – medium',    350000, 5),
    ('شاورما لحمة', 'Meat shawarma',    'شاورما لحمة كبير',  'Meat shawarma – large',     400000, 6),
    ('شاورما لحمة', 'Meat shawarma',    'شاورما لحمة صاروخ', 'Meat shawarma – rocket',    550000, 7),
    ('شاورما تركي', 'Turkish shawarma', 'شاورما دجاج تركي',  'Turkish chicken shawarma',  350000, 8),
    ('شاورما تركي', 'Turkish shawarma', 'شاورما لحمة تركي',  'Turkish meat shawarma',     450000, 9)
  ) as v(cat, cat_en, name, name_en, price, sort)
 where exists (select 1 from public.restaurants where id = '63c2cb14-9d9d-41de-82b4-671c381b89fc');
