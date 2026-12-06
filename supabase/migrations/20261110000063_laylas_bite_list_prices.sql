-- Layla's Bite: the PDF prices are already the 20%-off prices. Show the full price (PDF ÷ 0.8)
-- crossed out, so with the 20% offer the customer pays exactly the PDF price.
-- e.g. 1,200,000 in the PDF → listed 1,500,000, customer pays 1,200,000.
alter table public.menu_items add column if not exists price_usd numeric(10,2);
select set_config('saree3.trusted', 'on', true);
update public.menu_items m
   set price_lbp = round(m.price_lbp / 0.8),
       price_usd = round(round(m.price_lbp / 0.8) / 89500.0, 2)
 where m.restaurant_id = (select id from public.restaurants where slug = 'laylas-bite')
   and m.price_lbp is not null;
