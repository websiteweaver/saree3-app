-- Crazy Shawarma: 25% off the restaurant's own price, SAREE3 keeps its 100,000 per item (option A).
--   price shown = restaurant price × 0.75 + 100,000, with the old price (restaurant price + 100,000)
--   crossed out next to it. compare_lbp = that old price (any menu can use it).
alter table public.menu_items add column if not exists compare_lbp bigint;

update public.menu_items m
   set compare_lbp = m.price_lbp,
       price_lbp = round((m.price_lbp - 100000) * 0.75) + 100000
 where m.restaurant_id = '63c2cb14-9d9d-41de-82b4-671c381b89fc' and m.compare_lbp is null;

update public.restaurants set tagline = '🔥 خصم 25% على كل المنيو'
 where id = '63c2cb14-9d9d-41de-82b4-671c381b89fc';
