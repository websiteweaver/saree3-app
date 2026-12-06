-- Layla's Bite closes on Mondays. Its planned menu moves one day later (Mon→Tue … Sat→Sun),
-- and the kitchen shows as closed every Monday (Beirut time), so nobody can order then.

-- 1. Every planned day +1 (rows rebuilt because (item_id, day) is the key).
with moved as (
  delete from public.menu_schedule s using public.menu_items m
   where m.id = s.item_id
     and m.restaurant_id = (select id from public.restaurants where slug = 'laylas-bite')
  returning s.item_id, s.day
)
insert into public.menu_schedule (item_id, day)
select item_id, day + 1 from moved
on conflict do nothing;

-- 2. Closed on Mondays: switched off all Monday, back on at the first check on Tuesday.
create or replace function public.laylas_monday_closed()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_now timestamp := now() at time zone 'Asia/Beirut';
begin
  if extract(isodow from v_now) = 1 then
    update public.restaurants set is_open = false where slug = 'laylas-bite' and is_open;
  elsif extract(isodow from v_now) = 2 and extract(hour from v_now) = 0 then
    update public.restaurants set is_open = true where slug = 'laylas-bite' and not is_open;
  end if;
end;
$$;
revoke all on function public.laylas_monday_closed() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'saree3-laylas-monday';
    perform cron.schedule('saree3-laylas-monday', '4 * * * *', 'select public.laylas_monday_closed();');
  end if;
end $$;

select public.apply_menu_schedule();
select public.laylas_monday_closed();
