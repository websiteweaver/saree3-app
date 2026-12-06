-- C&S Laundry dish photos (uploaded to restaurants/cs-laundry/menu/<name>.jpg). Wash / iron / piece-count
-- versions of a garment share one photo.
update public.menu_items m
   set image_path = 'cs-laundry/menu/' || v.photo || '.jpg'
  from public.restaurants r, (values
    ('Shirt%', 'shirt'), ('Blouse%', 'blouse'), ('Trousers%', 'trousers'), ('Full suit%', 'suit'),
    ('Suit jacket%', 'jacket'), ('Wool coat%', 'woolcoat'), ('Puffer%', 'puffer'), ('Lab coat%', 'labcoat'),
    ('Skirt%', 'skirt'), ('Long dress%', 'dress'), ('Hoodie%', 'hoodie'), ('Underwear%', 'underwear'),
    ('Single blanket%', 'blanket1'), ('One-and-a-half blanket%', 'blanket1'), ('Double blanket%', 'blanket2'),
    ('%duvet%', 'duvet'), ('Shoe cleaning%', 'shoes'), ('Long boot%', 'boots'), ('Shoe clean & dry%', 'sameday')
  ) as v(pattern, photo)
 where r.slug = 'cs-laundry' and m.restaurant_id = r.id and m.name_en ilike v.pattern;
