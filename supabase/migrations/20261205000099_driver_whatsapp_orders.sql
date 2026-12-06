-- Per-captain switch: also send each new order offer to this captain on WhatsApp (with map links).
alter table public.drivers add column if not exists whatsapp_orders boolean not null default false;
