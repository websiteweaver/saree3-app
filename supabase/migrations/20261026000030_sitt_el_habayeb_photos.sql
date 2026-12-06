-- مطبخ ست الحبايب · dish photos, cut from the restaurant's own menu flyer.
-- Upload the files first to Storage → restaurants → sitt-el-habayeb/items/
update public.menu_items m
   set image_path = 'sitt-el-habayeb/items/' || v.file
  from public.restaurants r,
       (values ('كوسا ورق عنب', 'kousa-warak-enab.jpg'),
               ('ورق عنب باللحمة', 'warak-enab-lahme.jpg'),
               ('فوارخ', 'fawaregh.jpg'),
               ('صحن ست الحبايب', 'sahn-sitt-el-habayeb.jpg'),
               ('لوبيا باللحمة', 'loubieh-lahme.jpg'),
               ('يخنة بطاطا', 'yakhnet-batata.jpg'),
               ('شيكوفتا', 'chikofta.jpg'),
               ('بطاطا حرة', 'batata-harra.jpg'),
               ('هندبة', 'hindbeh.jpg'),
               ('مغمور', 'maghmour.jpg')) as v(name, file)
 where r.slug = 'sitt-el-habayeb'
   and m.restaurant_id = r.id
   and m.name = v.name;
