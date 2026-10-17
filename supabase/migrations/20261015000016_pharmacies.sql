-- ============================================================================
-- SAREE3 · pharmacies (and other shops) next to restaurants
--
-- A place's `kind` decides how customers order from it:
--   restaurant → menu with prices and a basket
--   pharmacy   → no menu: the customer writes what they need and the captain
--                buys it and collects the price on the receipt plus delivery
-- ============================================================================
alter table public.restaurants
  add column if not exists kind text not null default 'restaurant'
  check (kind in ('restaurant', 'pharmacy', 'shop'));

-- Zahrawi Pharmacy — no phone stored. Hidden until the app version that
-- supports pharmacies is out; then switch it on in Admin → Restaurants & menus.
insert into public.restaurants (slug, kind, name, name_ar, tagline, logo_path, address, lat, lng, is_active, sort)
values ('zahrawi', 'pharmacy', 'Zahrawi Pharmacy', 'صيدلية الزهراوي', 'Pharmacy', null,
        'Zahrawi Pharmacy - صيدلية الزهراوي', 33.893318, 35.483364, false, 10)
on conflict (slug) do nothing;
