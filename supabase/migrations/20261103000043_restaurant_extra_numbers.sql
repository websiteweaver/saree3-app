-- A restaurant can write to SAREE3 from more than one WhatsApp number (the kitchen's line and the
-- owner's own phone). Menus sent from any of them update the restaurant's menu; other messages
-- from them go to the team instead of the customer agent. Orders still go to notify_whatsapp.
alter table public.restaurant_private
  add column if not exists other_whatsapp text[] not null default '{}';

-- مطبخ ست الحبايب: the owner sends the daily menus from 81 925 120.
update public.restaurant_private rp
   set other_whatsapp = array(select distinct unnest(rp.other_whatsapp || array['96181925120'])),
       updated_at = now()
  from public.restaurants r
 where r.id = rp.restaurant_id and r.slug = 'sitt-el-habayeb';
