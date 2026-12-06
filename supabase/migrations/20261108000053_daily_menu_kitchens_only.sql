-- Only restaurants that really run a menu of the day can have their menu replaced from WhatsApp.
-- Nov 2026: Ya Leil Ya Ein's full menu got marked as "today's menu" (5 Nov) and vanished the next day.

alter table public.restaurants add column if not exists daily_menu boolean not null default false;
update public.restaurants set daily_menu = true where slug in ('sitt-el-habayeb', 'laylas-bite');

-- Ya Leil Ya Ein: a fixed menu again, every dish back on.
update public.menu_items m
   set daily = false, available_on = null, next_available_on = null
  from public.restaurants r
 where r.id = m.restaurant_id and r.slug = 'yaleil' and m.daily;
