-- ============================================================================
-- SAREE3 · Layla's Bite + menus planned ahead
--
-- Layla's Bite sends a 4-week menu instead of a daily WhatsApp flyer. Each dish is
-- saved once, with the days it's cooked in public.menu_schedule; every hour
-- apply_menu_schedule() puts today's dishes on (available_on = today in Beirut) and
-- takes yesterday's off. Restaurants without a schedule (WhatsApp menus) are untouched.
-- Rotation: week 1 from Mon 2 Nov 2026, then weeks 2, 3, 4, then week 1 again (30 Nov–5 Dec).
-- Two dishes a day, Monday to Saturday. Appetizers, salads and desserts: every day.
--
-- Upload first to Storage → restaurants → laylas-bite/ : logo.jpg, and items/*.jpg
-- ============================================================================

create table if not exists public.menu_schedule (
  item_id uuid not null references public.menu_items(id) on delete cascade,
  day date not null,
  primary key (item_id, day)
);
alter table public.menu_schedule enable row level security;
drop policy if exists "menu_schedule: admins" on public.menu_schedule;
create policy "menu_schedule: admins" on public.menu_schedule for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.apply_menu_schedule()
returns void language plpgsql security definer set search_path = public as $$
declare d date := public.beirut_today();
begin
  -- Today's planned dishes on.
  update public.menu_items m
     set available_on = d, is_available = true
   where exists (select 1 from public.menu_schedule s where s.item_id = m.id and s.day = d)
     and m.available_on is distinct from d;
  -- Planned dishes not cooked today off.
  update public.menu_items m
     set available_on = null
   where m.available_on is not null
     and exists (select 1 from public.menu_schedule s where s.item_id = m.id)
     and not exists (select 1 from public.menu_schedule s where s.item_id = m.id and s.day = d);
  -- Tomorrow's, so admins can see what's coming.
  update public.menu_items m
     set next_available_on = case when exists (select 1 from public.menu_schedule s where s.item_id = m.id and s.day = d + 1) then d + 1 end
   where exists (select 1 from public.menu_schedule s where s.item_id = m.id);
end;
$$;
revoke all on function public.apply_menu_schedule() from public, anon, authenticated;

insert into public.restaurants (slug, kind, name, name_ar, tagline, logo_path, address, lat, lng, is_active, sort)
values ('laylas-bite', 'restaurant', 'Layla''s Bite', 'ليلى بايت', 'Home cooking · new dishes every day',
        'laylas-bite/logo.jpg', 'بجانب Milo Chicken', 33.88791776, 35.53618829, true, 5)
on conflict (slug) do update set logo_path = excluded.logo_path, lat = excluded.lat, lng = excluded.lng, address = excluded.address;

-- New orders reach the kitchen on WhatsApp (kept private: never shown in the app).
insert into public.restaurant_private (restaurant_id, notify_whatsapp)
select id, '9613659080' from public.restaurants where slug = 'laylas-bite'
on conflict (restaurant_id) do update set notify_whatsapp = excluded.notify_whatsapp, updated_at = now();

do $$
declare
  rid uuid;
  s int := 100;
  m record;
  hit uuid;
begin
  select id into rid from public.restaurants where slug = 'laylas-bite';

  -- Daily dishes (one row per dish, its days in menu_schedule).
  for m in select * from (values
      ('كفتة وبطاطا مع رز', 'Kafta & Potatoes with Rice', 960000, null),
      ('باستا ألفريدو بالدجاج', 'Chicken Pasta Alfredo', 1080000, null),
      ('ملوخية عالدجاج مع رز', 'Mloukhieh with Chicken & Rice', 1080000, null),
      ('بطاطا سوفليه', 'Potato Soufflé', 840000, 'laylas-bite/items/batata-souffle.jpg'),
      ('فاصوليا بيضا بلحمة مع رز', 'White Beans with Meat & Rice', 960000, null),
      ('مكسيكان تشيكن مع رز', 'Mexican Chicken with Rice', 1080000, null),
      ('شيش برك', 'Shish Barak', 840000, 'laylas-bite/items/shish-barak.jpg'),
      ('فرّوج مشوي مع رز', 'Grilled Chicken with Rice', 1500000, null),
      ('صيادية', 'Sayadieh', 1080000, null),
      ('لوبيا بزيت', 'Green Beans in Oil', 720000, null),
      ('روستو مع بطاطا بوريه', 'Rosto with Mashed Potatoes', 1080000, null),
      ('برغل عالدجاج', 'Bulgur with Chicken', 960000, null),
      ('بازيلا وجزر بلحمة', 'Peas & Carrots with Meat', 840000, 'laylas-bite/items/bazella-jazar.jpg'),
      ('ستروغانوف دجاج مع رز', 'Chicken Stroganoff with Rice', 1200000, 'laylas-bite/items/stroganoff-djej.jpg'),
      ('كبة بالصينية مع لبن', 'Baked Kibbeh with Yogurt', 1080000, 'laylas-bite/items/kebbe-siniye.jpg'),
      ('دجاج وبطاطا بالفرن', 'Oven Chicken & Potatoes', 960000, 'laylas-bite/items/djej-batata-foren.jpg'),
      ('شيخ المحشي مع رز', 'Sheikh el Mehshi with Rice', 960000, null),
      ('باستا بشاميل', 'Pasta Béchamel', 840000, 'laylas-bite/items/pasta-bechamel.jpg'),
      ('مغربية عالدجاج', 'Moghrabieh with Chicken', 960000, 'laylas-bite/items/moghrabiyye-djej.jpg'),
      ('بيف ستيك مع تبولة وبطاطا مقلية', 'Beef Steak with Tabbouleh & Fries', 1320000, null),
      ('ورق عنب بزيت مع لبن', 'Vine Leaves in Oil with Yogurt', 840000, 'laylas-bite/items/wara2-3enab.jpg'),
      ('مسقعة باذنجان بزيت', 'Eggplant Msaqaa in Oil', 720000, null),
      ('داوود باشا مع رز', 'Daoud Basha with Rice', 960000, 'laylas-bite/items/daoud-basha.jpg'),
      ('غراتان نويل عالدجاج', 'Chicken Gratin Noël', 1080000, null),
      ('سبانخ بلحمة مع رز', 'Spinach with Meat & Rice', 960000, null),
      ('لازانيا', 'Lasagna', 1080000, 'laylas-bite/items/lasagna.jpg'),
      ('كوسا وباذنجان محشي', 'Stuffed Zucchini & Eggplant', 960000, null),
      ('رز عالدجاج مع لبن', 'Rice with Chicken & Yogurt', 960000, 'laylas-bite/items/rez-3a-djej.jpg'),
      ('لوبيا بلحمة مع رز', 'Green Beans with Meat & Rice', 960000, null),
      ('غراتان أرضي شوكي وبطاطا مع رز', 'Artichoke & Potato Gratin with Rice', 1080000, null),
      ('ستروغانوف لحمة مع رز', 'Beef Stroganoff with Rice', 1080000, null),
      ('منسف لحمة', 'Mansaf with Meat', 1080000, null),
      ('كشك بلحمة', 'Kishk with Meat', 840000, null),
      ('بامية بلحمة مع رز', 'Okra with Meat & Rice', 960000, null),
      ('باستا باللحمة', 'Pasta with Meat', 840000, null),
      ('محشي ملفوف مع لبن', 'Stuffed Cabbage with Yogurt', 840000, 'laylas-bite/items/mehshi-malfouf.jpg'),
      ('فاصوليا بزيت', 'Beans in Oil', 720000, null),
      ('كباب مشوي بالفرن مع رز', 'Oven Kebab with Rice', 1080000, null),
      ('يخنة خضرا بلحمة مع رز', 'Vegetable Stew with Meat & Rice', 960000, null),
      ('مقلوبة باذنجان', 'Eggplant Maqloubeh', 960000, 'laylas-bite/items/ma2loube-batenjen.jpg'),
      ('شاكرية', 'Shakriyeh', 960000, null),
      ('يخنة بطاطا مع رز', 'Potato Stew with Rice', 840000, 'laylas-bite/items/yakhnet-batata.jpg')
    ) v(name, name_en, price, image)
  loop
    select id into hit from public.menu_items
     where restaurant_id = rid and daily and public.dish_key(name) = public.dish_key(m.name) limit 1;
    if hit is null then
      insert into public.menu_items (restaurant_id, category, category_en, name, name_en, price_lbp, sort, daily, is_available, image_path)
      values (rid, 'أطباق اليوم', 'Today''s dishes', m.name, m.name_en, m.price, s, true, true, m.image)
      returning id into hit;
      s := s + 1;
    else
      update public.menu_items set name_en = m.name_en, price_lbp = m.price, image_path = coalesce(m.image, image_path) where id = hit;
    end if;
  end loop;

  insert into public.menu_schedule (item_id, day)
  select i.id, v.day::date
    from (values
      ('كفتة وبطاطا مع رز', '2026-11-02'),
      ('باستا ألفريدو بالدجاج', '2026-11-02'),
      ('ملوخية عالدجاج مع رز', '2026-11-03'),
      ('بطاطا سوفليه', '2026-11-03'),
      ('فاصوليا بيضا بلحمة مع رز', '2026-11-04'),
      ('مكسيكان تشيكن مع رز', '2026-11-04'),
      ('شيش برك', '2026-11-05'),
      ('فرّوج مشوي مع رز', '2026-11-05'),
      ('صيادية', '2026-11-06'),
      ('لوبيا بزيت', '2026-11-06'),
      ('روستو مع بطاطا بوريه', '2026-11-07'),
      ('برغل عالدجاج', '2026-11-07'),
      ('بازيلا وجزر بلحمة', '2026-11-09'),
      ('ستروغانوف دجاج مع رز', '2026-11-09'),
      ('كبة بالصينية مع لبن', '2026-11-10'),
      ('دجاج وبطاطا بالفرن', '2026-11-10'),
      ('شيخ المحشي مع رز', '2026-11-11'),
      ('باستا بشاميل', '2026-11-11'),
      ('مغربية عالدجاج', '2026-11-12'),
      ('بيف ستيك مع تبولة وبطاطا مقلية', '2026-11-12'),
      ('ورق عنب بزيت مع لبن', '2026-11-13'),
      ('مسقعة باذنجان بزيت', '2026-11-13'),
      ('داوود باشا مع رز', '2026-11-14'),
      ('غراتان نويل عالدجاج', '2026-11-14'),
      ('سبانخ بلحمة مع رز', '2026-11-16'),
      ('لازانيا', '2026-11-16'),
      ('كوسا وباذنجان محشي', '2026-11-17'),
      ('رز عالدجاج مع لبن', '2026-11-17'),
      ('لوبيا بلحمة مع رز', '2026-11-18'),
      ('دجاج وبطاطا بالفرن', '2026-11-18'),
      ('غراتان أرضي شوكي وبطاطا مع رز', '2026-11-19'),
      ('ستروغانوف لحمة مع رز', '2026-11-19'),
      ('صيادية', '2026-11-20'),
      ('ورق عنب بزيت مع لبن', '2026-11-20'),
      ('منسف لحمة', '2026-11-21'),
      ('كشك بلحمة', '2026-11-21'),
      ('بامية بلحمة مع رز', '2026-11-23'),
      ('باستا باللحمة', '2026-11-23'),
      ('محشي ملفوف مع لبن', '2026-11-24'),
      ('مكسيكان تشيكن مع رز', '2026-11-24'),
      ('فاصوليا بزيت', '2026-11-25'),
      ('كباب مشوي بالفرن مع رز', '2026-11-25'),
      ('يخنة خضرا بلحمة مع رز', '2026-11-26'),
      ('مقلوبة باذنجان', '2026-11-26'),
      ('لوبيا بزيت', '2026-11-27'),
      ('مسقعة باذنجان بزيت', '2026-11-27'),
      ('شاكرية', '2026-11-28'),
      ('يخنة بطاطا مع رز', '2026-11-28'),
      ('كفتة وبطاطا مع رز', '2026-11-30'),
      ('باستا ألفريدو بالدجاج', '2026-11-30'),
      ('ملوخية عالدجاج مع رز', '2026-12-01'),
      ('بطاطا سوفليه', '2026-12-01'),
      ('فاصوليا بيضا بلحمة مع رز', '2026-12-02'),
      ('مكسيكان تشيكن مع رز', '2026-12-02'),
      ('شيش برك', '2026-12-03'),
      ('فرّوج مشوي مع رز', '2026-12-03'),
      ('صيادية', '2026-12-04'),
      ('لوبيا بزيت', '2026-12-04'),
      ('روستو مع بطاطا بوريه', '2026-12-05'),
      ('برغل عالدجاج', '2026-12-05')
    ) v(name, day)
    join public.menu_items i on i.restaurant_id = rid and i.daily and public.dish_key(i.name) = public.dish_key(v.name)
  on conflict do nothing;

  -- Every day: appetizers, salads, desserts.
  insert into public.menu_items (restaurant_id, category, category_en, name, name_en, price_lbp, sort, daily, is_available)
  select rid, v.c, v.ce, v.n, v.ne, v.p, v.so, false, true
    from (values
      ('مقبلات', 'Appetizers', 'سمبوسك جبنة (٦ قطع)', 'Cheese Sambousek (6 pcs)', 480000, 500),
      ('مقبلات', 'Appetizers', 'سمبوسك لحمة (٦ قطع)', 'Meat Sambousek (6 pcs)', 360000, 501),
      ('مقبلات', 'Appetizers', 'رقاقات جبنة (٦ قطع)', 'Cheese Rolls (6 pcs)', 600000, 502),
      ('مقبلات', 'Appetizers', 'كبة قراص (٦ قطع)', 'Kibbeh Balls (6 pcs)', 600000, 503),
      ('مقبلات', 'Appetizers', 'علبة بطاطا', 'Box of Fries', 300000, 504),
      ('سلطات', 'Salads', 'سلطة صغيرة', 'Small Salad', 180000, 505),
      ('سلطات', 'Salads', 'تبولة صغيرة', 'Small Tabbouleh', 300000, 506),
      ('حلويات', 'Desserts', 'جيلو', 'Jello', 144000, 507),
      ('حلويات', 'Desserts', 'براوني', 'Brownie', 180000, 508)
    ) v(c, ce, n, ne, p, so)
   where not exists (select 1 from public.menu_items x where x.restaurant_id = rid and x.name = v.n);
end $$;

select public.apply_menu_schedule();

-- Every hour (cheap and safe to repeat): midnight in Beirut is covered whatever the season.
do $$
begin
  perform cron.unschedule('saree3-menu-schedule');
exception when others then null;
end $$;
do $$
begin
  perform cron.schedule('saree3-menu-schedule', '2 * * * *', 'select public.apply_menu_schedule();');
exception when others then raise notice 'pg_cron not available: run select public.apply_menu_schedule(); daily';
end $$;
