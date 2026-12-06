-- A dish's dollar price follows its lira price. When a restaurant changed a price in its app only
-- the L.L changed, so the menu showed two different prices (Layla's: 1,250,000 L.L but $16.76).
alter table public.menu_items add column if not exists price_usd numeric(10,2);

create or replace function public.menu_items_usd_sync()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.price_lbp is not null and (tg_op = 'INSERT' and new.price_usd is null
       or tg_op = 'UPDATE' and new.price_lbp is distinct from old.price_lbp and new.price_usd is not distinct from old.price_usd) then
    new.price_usd := round(new.price_lbp / greatest(coalesce((select usd_rate_lbp from public.app_settings where id = 1), 89500), 1)::numeric, 2);
  end if;
  return new;
end;
$$;
drop trigger if exists menu_items_usd_sync on public.menu_items;
create trigger menu_items_usd_sync before insert or update of price_lbp on public.menu_items
  for each row execute function public.menu_items_usd_sync();

-- Fix the ones already out of step (more than 2% apart) or missing.
update public.menu_items m
   set price_usd = round(m.price_lbp / greatest(s.usd_rate_lbp, 1)::numeric, 2)
  from public.app_settings s
 where s.id = 1 and m.price_lbp is not null
   and (m.price_usd is null or abs(m.price_lbp - m.price_usd * s.usd_rate_lbp) > s.usd_rate_lbp * 0.02);
