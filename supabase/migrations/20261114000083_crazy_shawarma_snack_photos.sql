-- Crazy Shawarma deals + snacks photos (082 was already pushed with the shawarma ones only). (uploaded to restaurants/crazy-shawarma/menu/<slug>.jpg).
update public.menu_items m
   set image_path = 'crazy-shawarma/menu/' || v.photo || '.jpg'
  from public.restaurants r, (values
    ('1 kg chicken shawarma + garlic, pickles & fries', 'kilo-deal'), ('Combo: any meal + fries + Pepsi', 'combo'),
    ('Chicken burger', 'chicken-burger'), ('Beef burger', 'beef-burger'), ('Fatayel (chicken strips)', 'fatayel'),
    ('Zinger', 'zinger'), ('Crispy', 'crispy'), ('Taouk', 'taouk'), ('Fajita', 'fajita'), ('Francisco', 'francisco'),
    ('Kafta', 'kafta'), ('Chicken sub', 'chicken-sub'), ('Charcoal chicken', 'charcoal-chicken')
  ) as v(name, photo)
 where r.slug = 'crazy-shawarma' and m.restaurant_id = r.id and m.name_en = v.name;
