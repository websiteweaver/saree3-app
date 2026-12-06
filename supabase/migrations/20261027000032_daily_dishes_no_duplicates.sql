-- ============================================================================
-- SAREE3 · one row per daily dish
--
-- Forwarding the same menu several times, or the menu writing a dish a little
-- differently ("رز برياني" / "رز برياني ودقوس", "تشيكوفتا" / "شيكوفتا",
-- "قريدس بكريمة و رز أبيض" / "قريدس بكريمة ورز أبيض"), could add the same dish
-- again. This merges the copies (keeping the photo, the dates and customers'
-- favourites) and stops it from happening again.
-- ============================================================================

-- The same dish however it is written: no harakat, one form of each letter, no "ال",
-- تش = ش, no spaces, punctuation or (notes in brackets).
create or replace function public.dish_key(p text)
returns text language sql immutable parallel safe as $$
  select regexp_replace(
           regexp_replace(
             regexp_replace(
               translate(
                 regexp_replace(regexp_replace(lower(coalesce(p, '')), '\([^)]*\)', '', 'g'), '[ً-ْـ]', '', 'g'),
                 'أإآىةغ', 'ااايهخ'),
               '(^|\s)ال', '\1', 'g'),
             '(^|\s)تش', '\1ش', 'g'),
           '[[:space:][:punct:]،؛؟–—]', '', 'g')
$$;

-- "رز برياني ودقوس" was entered by hand; the menu calls it "رز برياني". Same dish:
-- keep one, called "رز برياني".
delete from public.menu_items m
 using public.restaurants r
 where r.id = m.restaurant_id and r.slug = 'sitt-el-habayeb' and m.name = 'رز برياني ودقوس'
   and exists (select 1 from public.menu_items x where x.restaurant_id = r.id and x.name = 'رز برياني');
update public.menu_items m set name = 'رز برياني'
  from public.restaurants r
 where r.id = m.restaurant_id and r.slug = 'sitt-el-habayeb' and m.name = 'رز برياني ودقوس';

-- Merge every group of copies of a daily dish into one row.
do $$
declare
  g record;
  keep uuid;
begin
  for g in
    select restaurant_id, public.dish_key(name) k
      from public.menu_items
     where daily
     group by 1, 2
    having count(*) > 1
  loop
    -- Keep the copy with a photo, then the one on a menu now, then the oldest.
    select id into keep
      from public.menu_items
     where restaurant_id = g.restaurant_id and daily and public.dish_key(name) = g.k
     order by (image_path is not null) desc,
              (coalesce(available_on, next_available_on) is not null) desc,
              created_at
     limit 1;

    update public.menu_items k
       set available_on      = (select max(available_on) from public.menu_items x where x.restaurant_id = g.restaurant_id and x.daily and public.dish_key(x.name) = g.k),
           next_available_on = (select max(next_available_on) from public.menu_items x where x.restaurant_id = g.restaurant_id and x.daily and public.dish_key(x.name) = g.k),
           image_path        = coalesce(k.image_path, (select x.image_path from public.menu_items x where x.restaurant_id = g.restaurant_id and x.daily and public.dish_key(x.name) = g.k and x.image_path is not null limit 1))
     where k.id = keep;

    -- Customers' hearts move to the dish that stays.
    update public.favorites f set menu_item_id = keep
     where f.menu_item_id in (select id from public.menu_items x where x.restaurant_id = g.restaurant_id and x.daily and public.dish_key(x.name) = g.k and x.id <> keep)
       and not exists (select 1 from public.favorites o where o.client_id = f.client_id and o.menu_item_id = keep);

    delete from public.menu_items x
     where x.restaurant_id = g.restaurant_id and x.daily and public.dish_key(x.name) = g.k and x.id <> keep;
  end loop;
end $$;

-- From now on the database itself refuses a second copy of a daily dish.
create unique index if not exists menu_items_daily_dish_uq
  on public.menu_items (restaurant_id, public.dish_key(name)) where daily;

-- The WhatsApp menu reader finds an existing dish by the same rule.
create or replace function public.find_daily_dish(p_restaurant uuid, p_name text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.menu_items
   where restaurant_id = p_restaurant and daily and public.dish_key(name) = public.dish_key(p_name)
   limit 1
$$;
revoke all on function public.find_daily_dish(uuid, text) from public, anon, authenticated;
grant execute on function public.find_daily_dish(uuid, text) to service_role;
