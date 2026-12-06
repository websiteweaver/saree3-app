-- Offer images ("posters"): a restaurant (or an admin) uploads a picture of its offer; it shows on the
-- home "Offers" row and on the restaurant's page. Separate from menu_offers (percent discounts), so a
-- poster never changes a price. Images live in the restaurants bucket under <slug>/posters/.
create table if not exists public.restaurant_posters (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  image_path text not null,
  ends_on date,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists restaurant_posters_restaurant_idx on public.restaurant_posters (restaurant_id);

alter table public.restaurant_posters enable row level security;

create policy "restaurant_posters: everyone reads live ones" on public.restaurant_posters
  for select to anon, authenticated
  using ((is_active and (ends_on is null or ends_on >= (now() at time zone 'Asia/Beirut')::date))
         or public.is_restaurant_staff(restaurant_id) or public.is_admin());

create policy "restaurant_posters: staff and admins write" on public.restaurant_posters
  for all to authenticated
  using (public.is_restaurant_staff(restaurant_id) or public.is_admin())
  with check (public.is_restaurant_staff(restaurant_id) or public.is_admin());

grant select on public.restaurant_posters to anon, authenticated;
grant insert, update, delete on public.restaurant_posters to authenticated;
