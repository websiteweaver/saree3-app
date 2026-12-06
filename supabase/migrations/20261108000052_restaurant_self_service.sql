-- Restaurants run their own menu and offers from the restaurant app, without asking SAREE3:
--   • add, edit, delete dishes; change photos, prices, sections; sold out on/off
--   • offers: X% off on chosen weekdays between two dates (e.g. 25% Mon–Thu for a month),
--     on the whole menu, one section, or chosen dishes. Customers see the new price
--     (old one struck through) and get a push the first time an offer goes live.
--   • "Deals" sections and pinned dishes come first on the menu.

-- 1. Staff edit their own restaurant's dishes -----------------------------------------
alter table public.menu_items add column if not exists pinned boolean not null default false;

drop policy if exists "menu_items: restaurant staff write" on public.menu_items;
create policy "menu_items: restaurant staff write" on public.menu_items
  for all to authenticated
  using (public.is_restaurant_staff(restaurant_id))
  with check (public.is_restaurant_staff(restaurant_id) and price_lbp between 0 and 100000000);

-- Staff see their whole menu (including tomorrow's daily dishes).
drop policy if exists "menu_items: restaurant staff read" on public.menu_items;
create policy "menu_items: restaurant staff read" on public.menu_items
  for select to authenticated using (public.is_restaurant_staff(restaurant_id));

-- Photos: staff upload into their restaurant's folder of the public "restaurants" bucket (<slug>/…).
create or replace function public.is_staff_of_slug(p_slug text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.restaurants r join public.restaurant_staff s on s.restaurant_id = r.id
                  where r.slug = p_slug and s.profile_id = auth.uid());
$$;
grant execute on function public.is_staff_of_slug(text) to authenticated;

drop policy if exists "restaurants bucket: staff uploads" on storage.objects;
create policy "restaurants bucket: staff uploads" on storage.objects
  for insert to authenticated with check (bucket_id = 'restaurants' and public.is_staff_of_slug((storage.foldername(name))[1]));
drop policy if exists "restaurants bucket: staff updates" on storage.objects;
create policy "restaurants bucket: staff updates" on storage.objects
  for update to authenticated using (bucket_id = 'restaurants' and public.is_staff_of_slug((storage.foldername(name))[1]));

-- 2. Offers (table menu_offers: an older, empty restaurant_offers table with other columns already exists) ---------------------------------------------------------------------------
create table if not exists public.menu_offers (
  id             bigint generated always as identity primary key,
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  pct            int not null check (pct between 1 and 90),
  -- ISO weekdays: 1 = Monday … 7 = Sunday. Empty = every day.
  days           int[] not null default '{}',
  starts_on      date not null default (now() at time zone 'Asia/Beirut')::date,
  ends_on        date,
  applies_to     text not null default 'ALL' check (applies_to in ('ALL', 'CATEGORY', 'ITEMS')),
  category       text,
  item_ids       uuid[] not null default '{}',
  note_ar        text,
  note_en        text,
  is_active      boolean not null default true,
  announced_at   timestamptz,
  created_at     timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists menu_offers_restaurant on public.menu_offers (restaurant_id);
alter table public.menu_offers enable row level security;

drop policy if exists "menu_offers: everyone reads live ones" on public.menu_offers;
create policy "menu_offers: everyone reads live ones" on public.menu_offers
  for select to anon, authenticated
  using (is_active and (ends_on is null or ends_on >= (now() at time zone 'Asia/Beirut')::date)
         or public.is_restaurant_staff(restaurant_id) or public.is_admin());
drop policy if exists "menu_offers: staff and admins write" on public.menu_offers;
create policy "menu_offers: staff and admins write" on public.menu_offers
  for all to authenticated
  using (public.is_restaurant_staff(restaurant_id) or public.is_admin())
  with check (public.is_restaurant_staff(restaurant_id) or public.is_admin());

-- A new live offer → one "offer" push to customers (send_announcements sends it, 10:00–21:00).
create or replace function public.menu_offers_announce()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.restaurants;
  days_ar text;
begin
  if not new.is_active or new.announced_at is not null then return new; end if;
  select * into r from public.restaurants where id = new.restaurant_id;
  if r.id is null or not r.is_active then return new; end if;
  days_ar := case when coalesce(array_length(new.days, 1), 0) in (0, 7) then 'كل يوم'
    else (select string_agg((array['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'])[d], '، ' order by d) from unnest(new.days) d) end;
  insert into public.announcements (kind, restaurant_id, title_ar, body_ar, title_en, body_en)
  values ('OFFER', r.id,
          format('🎁 خصم %s%% من %s', new.pct, coalesce(r.name_ar, r.name)),
          format('%s%s · اطلب هلّق على سريع', days_ar, case when new.applies_to = 'ALL' then '' else ' · على أصناف مختارة' end),
          format('🎁 %s%% off at %s', new.pct, r.name),
          'Order now on SAREE3');
  new.announced_at := now();
  return new;
end;
$$;
drop trigger if exists menu_offers_announce on public.menu_offers;
create trigger menu_offers_announce before insert or update of is_active on public.menu_offers
  for each row execute function public.menu_offers_announce();

-- Best live offer % for a dish today (Beirut). The app shows the same price; order totals use it.
create or replace function public.dish_offer_pct(p_item uuid)
returns int language sql stable security definer set search_path = public as $$
  with t as (select (now() at time zone 'Asia/Beirut')::date d)
  select coalesce(max(o.pct), 0)::int
    from public.menu_items m
    join public.menu_offers o on o.restaurant_id = m.restaurant_id, t
   where m.id = p_item and o.is_active
     and o.starts_on <= t.d and (o.ends_on is null or o.ends_on >= t.d)
     and (coalesce(array_length(o.days, 1), 0) = 0 or extract(isodow from t.d)::int = any (o.days))
     and (o.applies_to = 'ALL'
          or (o.applies_to = 'CATEGORY' and o.category = m.category)
          or (o.applies_to = 'ITEMS' and m.id = any (o.item_ids)));
$$;
grant execute on function public.dish_offer_pct(uuid) to anon, authenticated;
