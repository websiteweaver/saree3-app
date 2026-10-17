-- A restaurant can also show its full printed menu as one picture ("See full menu").
alter table public.restaurants add column if not exists menu_image_path text;
update public.restaurants set menu_image_path = 'yaleil/menu.jpg' where slug = 'yaleil' and menu_image_path is null;
