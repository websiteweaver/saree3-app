-- Captains see the restaurant's address as the pickup. Some were empty (Grillz, Crackers — the
-- pickup showed only the name), one had a phone number in it (Zahrawi), one had no area (Layla's).
-- Empty ones get the area of their pin; the owner can type the exact street in Admin → Restaurants.
update public.restaurants r
   set address = coalesce((select z.name_en from public.zones z where z.id = public.zone_for(r.lat::numeric, r.lng::numeric)) || ', Beirut', 'Beirut')
 where nullif(btrim(r.address), '') is null and r.lat is not null;

update public.restaurants
   set address = 'صيدلية الزهراوي – Zahrawi Pharmacy, ' || coalesce((select z.name_en from public.zones z where z.id = public.zone_for(lat::numeric, lng::numeric)), 'Beirut')
 where slug = 'zahrawi';

update public.restaurants set address = 'بجانب Milo Chicken، برج حمود' where slug = 'laylas-bite';
