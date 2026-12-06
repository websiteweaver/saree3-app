-- C&S Laundry: 20% off everything for SAREE3 customers (every day, no end date). Shows as the 🔥
-- banner and struck-through prices; the laundry bill on the return trip is the discounted total.
-- To stop it: Admin → Restaurants, or delete this offer.
insert into public.menu_offers (restaurant_id, pct, applies_to, note_ar, note_en)
select r.id, 20, 'ALL', 'خصم خاص لزباين سريع', 'Special discount for SAREE3 customers'
  from public.restaurants r
 where r.slug = 'cs-laundry'
   and not exists (select 1 from public.menu_offers o where o.restaurant_id = r.id and o.pct = 20 and o.is_active);
