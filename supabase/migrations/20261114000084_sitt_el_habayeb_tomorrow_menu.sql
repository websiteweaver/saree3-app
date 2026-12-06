-- Sitt el Habayeb sent Sunday's (15 Nov) menu on Saturday evening with no day written on it, and the
-- WhatsApp reader took it as Saturday's. Move it to the 15th; Saturday's menu (sent the night before) stays.
do $$
declare rid uuid := (select id from public.restaurants where slug = 'sitt-el-habayeb');
begin
  update public.menu_items
     set next_available_on = date '2026-11-15',
         available_on = case when name = 'تشيكوفتا' then available_on else null end
   where restaurant_id = rid and daily
     and name in ('كبة بحينة • كبة بلحمة 2 رقاقات لحمة رقاقات جينة', 'رز بدجاج ولبن', 'رز باللحمة ولبن',
                  'صحن مقالي مشكل', 'سمك فيليه وبطاطا وبسلطة', 'تشيكوفتا');
end $$;
