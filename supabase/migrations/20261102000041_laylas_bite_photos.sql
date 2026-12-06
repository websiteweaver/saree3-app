-- Layla's Bite · photos for every dish (made in Magnific).
-- Upload first to Storage → restaurants → laylas-bite/items/ (the 36 files in store-assets/laylas-bite/items).
update public.menu_items m
   set image_path = 'laylas-bite/items/' || v.file
  from public.restaurants r,
       (values
    ('كفتة وبطاطا مع رز', 'kafta-batata.jpg'),
    ('باستا ألفريدو بالدجاج', 'pasta-alfredo.jpg'),
    ('ملوخية عالدجاج مع رز', 'mloukhieh-djej.jpg'),
    ('فاصوليا بيضا بلحمة مع رز', 'fasoulia-bayda-lahme.jpg'),
    ('مكسيكان تشيكن مع رز', 'mexican-chicken.jpg'),
    ('فرّوج مشوي مع رز وقلوبات', 'farrouj-meshwe.jpg'),
    ('صيادية', 'sayadieh.jpg'),
    ('لوبيا بزيت', 'loubieh-zeit.jpg'),
    ('روستو مع بطاطا بوريه', 'rosto.jpg'),
    ('برغل عالدجاج', 'bourghol-djej.jpg'),
    ('شيخ المحشي مع رز', 'sheikh-el-mehshi.jpg'),
    ('بيف ستيك مع تبولة وبطاطا مقلية', 'beefsteak.jpg'),
    ('مسقعة باذنجان بزيت', 'msaqaa-batenjen.jpg'),
    ('غراتان نويل عالدجاج', 'gratin-noel-djej.jpg'),
    ('سبانخ بلحمة مع رز', 'sbenikh-lahme.jpg'),
    ('كوسا وباذنجان محشي', 'kousa-batenjen-mehshi.jpg'),
    ('لوبيا بلحمة مع رز', 'loubieh-lahme.jpg'),
    ('غراتان أرضي شوكي وبطاطا مع رز', 'gratin-ard-shouki.jpg'),
    ('ستروغانوف لحمة مع رز', 'stroganoff-lahme.jpg'),
    ('منسف لحمة', 'mansaf.jpg'),
    ('كشك بلحمة', 'keshk-lahme.jpg'),
    ('بامية بلحمة مع رز', 'bamieh-lahme.jpg'),
    ('باستا باللحمة', 'pasta-lahme.jpg'),
    ('فاصوليا بزيت', 'fasoulia-zeit.jpg'),
    ('كباب مشوي بالفرن مع رز', 'kabab-foren.jpg'),
    ('يخنة خضرا بلحمة مع رز', 'yakhnet-khodra.jpg'),
    ('شاكرية', 'shakriyeh.jpg'),
    ('سمبوسك جبنة (٦ قطع)', 'sambousek-jebne.jpg'),
    ('سمبوسك لحمة (٦ قطع)', 'sambousek-lahme.jpg'),
    ('رقاقات جبنة (٦ قطع)', 'rkakat-jebne.jpg'),
    ('كبة قراص (٦ قطع)', 'kebbe-2ras.jpg'),
    ('علبة بطاطا', 'fries-box.jpg'),
    ('سلطة صغيرة', 'salata-mini.jpg'),
    ('تبولة صغيرة', 'tabboule-mini.jpg'),
    ('جيلو', 'jello.jpg'),
    ('براوني', 'brownie.jpg')
       ) v(name, file)
 where r.slug = 'laylas-bite' and m.restaurant_id = r.id
   and public.dish_key(m.name) = public.dish_key(v.name);
