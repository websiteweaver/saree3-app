-- Crazy Shawarma dish photos (uploaded to restaurants/crazy-shawarma/menu/<slug>.jpg).
update public.menu_items m
   set image_path = 'crazy-shawarma/menu/' || v.photo || '.jpg'
  from public.restaurants r, (values
    ('Chicken shawarma – medium', 'chicken-medium'), ('Chicken shawarma – large', 'chicken-large'),
    ('Chicken shawarma – rocket', 'chicken-rocket'), ('Meat shawarma – small', 'meat-small'),
    ('Meat shawarma – medium', 'meat-medium'), ('Meat shawarma – large', 'meat-large'),
    ('Meat shawarma – rocket', 'meat-rocket'), ('Turkish chicken shawarma', 'turkish-chicken'),
    ('Turkish meat shawarma', 'turkish-meat')
  ) as v(name, photo)
 where r.slug = 'crazy-shawarma' and m.restaurant_id = r.id and m.name_en = v.name;
