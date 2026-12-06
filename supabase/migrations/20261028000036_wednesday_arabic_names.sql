-- ============================================================================
-- مطبخ ست الحبايب · Wednesday: right Arabic names, no duplicates.
-- The automatic reading misspelled some names (قريس بكرمية, يامية, مقمس, فوشتشيني)
-- and so created a second copy of dishes that already existed with the right name.
-- For each one: if the correctly named dish exists, it takes over (today's date,
-- price, photo) and the misspelled copy comes off the menu; otherwise the copy is
-- just renamed.
-- ============================================================================
do $$
declare
  rid uuid;
  f record;
  bad public.menu_items;
  good public.menu_items;
begin
  select id into rid from public.restaurants where slug = 'sitt-el-habayeb';
  if rid is null then return; end if;

  for f in
    select * from (values
      ('Creamy Shrimp with White Rice', 'قريدس بكريمة و رز أبيض', null::text),
      ('Okra in Oil',                   'بامية بزيت',             null),
      ('Maghmous',                      'مغمس',                   null),
      ('Fettuccine with Escalope',      'فوتشيني واسكالوب',       null),
      ('Moghrabieh',                    'مغربية',                 'قريدس بكريمة و رز أبيض')
    ) as v(name_en, name_ar, note)
  loop
    for bad in
      select * from public.menu_items
       where restaurant_id = rid and daily and name_en = f.name_en
         and public.dish_key(name) <> public.dish_key(f.name_ar)
    loop
      select * into good from public.menu_items
       where restaurant_id = rid and daily and id <> bad.id
         and public.dish_key(name) = public.dish_key(f.name_ar)
       limit 1;

      if good.id is not null then
        update public.menu_items
           set name_en = f.name_en,
               price_lbp = bad.price_lbp,
               category = bad.category, category_en = bad.category_en,
               image_path = coalesce(bad.image_path, good.image_path),
               available_on = coalesce(bad.available_on, good.available_on),
               next_available_on = coalesce(bad.next_available_on, good.next_available_on),
               is_available = true,
               description = coalesce(f.note, good.description)
         where id = good.id;
        update public.menu_items
           set available_on = null, next_available_on = null, is_available = false
         where id = bad.id;
      else
        update public.menu_items
           set name = f.name_ar, description = coalesce(f.note, description)
         where id = bad.id;
      end if;
      good := null;
    end loop;
  end loop;
end $$;
