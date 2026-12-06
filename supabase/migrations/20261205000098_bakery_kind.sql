-- Pharmacies are gone from SAREE3; bakeries are a new kind of place.
delete from public.restaurants where kind = 'pharmacy';
alter table public.restaurants drop constraint if exists restaurants_kind_check;
alter table public.restaurants add constraint restaurants_kind_check check (kind in ('restaurant', 'bakery', 'shop'));
update public.restaurants set kind = 'bakery' where slug = 'turk-bakery';
