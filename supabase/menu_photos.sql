-- Menu photos: point each dish at its picture in the "restaurants" bucket.
-- Files are named <restaurant slug>-<menu sort>.jpg, e.g. crackers/items/crackers-101.jpg.
-- Only dishes whose picture is already uploaded are changed, so this is safe
-- to run again after each upload.
update public.menu_items m
   set image_path = r.slug || '/items/' || r.slug || '-' || m.sort || '.jpg'
  from public.restaurants r
 where m.restaurant_id = r.id
   and r.slug in ('crackers', 'grillz', 'yaleil')
   and exists (
     select 1 from storage.objects o
      where o.bucket_id = 'restaurants'
        and o.name = r.slug || '/items/' || r.slug || '-' || m.sort || '.jpg'
   );

-- Check: dishes per restaurant with / without a photo.
select r.slug, count(*) filter (where m.image_path is not null) as with_photo, count(*) as dishes
  from public.menu_items m join public.restaurants r on r.id = m.restaurant_id
 group by r.slug order by r.slug;
