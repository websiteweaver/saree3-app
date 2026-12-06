-- Customers hear about every new offer: a changed discount % and every new offer poster
-- (the poster's linked dish, with its price, when it has one). Same pipeline as stores/offers:
-- announcements -> send_announcements() every 10 min, 10:00-21:00 Beirut -> broadcast push.

create or replace function public.menu_offers_announce()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  r public.restaurants;
  days_ar text;
begin
  if not new.is_active then return new; end if;
  -- already announced, unless the discount % was just changed
  if new.announced_at is not null and not (tg_op = 'UPDATE' and old.pct is distinct from new.pct) then return new; end if;
  select * into r from public.restaurants where id = new.restaurant_id;
  if r.id is null or not r.is_active then return new; end if;
  days_ar := case when coalesce(array_length(new.days, 1), 0) in (0, 7) then 'كل يوم'
    else (select string_agg((array['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'])[d], '، ' order by d) from unnest(new.days) d) end;
  insert into public.announcements (kind, restaurant_id, title_ar, body_ar, title_en, body_en)
  values ('OFFER', r.id,
          format('🎁 خصم %s%% من %s', new.pct, coalesce(r.name_ar, r.name)),
          format('%s%s · اطلب الآن عبر سريع', days_ar, case when new.applies_to = 'ALL' then '' else ' · على أصناف مختارة' end),
          format('🎁 %s%% off at %s', new.pct, r.name),
          'Order now on SAREE3');
  new.announced_at := now();
  return new;
end;
$$;

create or replace function public.restaurant_posters_announce()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  s public.app_settings;
  r public.restaurants;
  m public.menu_items;
  price text;
begin
  select * into s from public.app_settings where id = 1;
  if not coalesce(s.announce_offers, false) or not new.is_active then return null; end if;
  select * into r from public.restaurants where id = new.restaurant_id;
  if r.id is null or not r.is_active then return null; end if;
  if new.menu_item_id is not null then select * into m from public.menu_items where id = new.menu_item_id; end if;
  price := case when m.id is not null then ' · $' || trim(to_char(round(m.price_lbp / 89500.0, 2), 'FM999990.99')) else '' end;
  insert into public.announcements (kind, restaurant_id, title_ar, body_ar, title_en, body_en)
  values ('OFFER', r.id,
          '🔥 عرض جديد من ' || coalesce(r.name_ar, r.name),
          coalesce(nullif(m.name, ''), 'تعرّفوا على العرض') || price || ' · اطلبه الآن عبر سريع',
          '🔥 New offer at ' || r.name,
          coalesce(nullif(m.name_en, ''), nullif(m.name, ''), 'See the offer') || price || ' · order it now on SAREE3');
  return null;
end;
$$;

drop trigger if exists restaurant_posters_announce on public.restaurant_posters;
create trigger restaurant_posters_announce after insert on public.restaurant_posters
  for each row execute function public.restaurant_posters_announce();
