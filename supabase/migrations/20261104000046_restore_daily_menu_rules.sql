-- Restores the daily-menu rules from 20261027000031 after a `db push` re-ran the older 029 migration
-- (which put back the first version of the menu rule and of set_dish_today).
-- A daily dish shows when it is on today's menu OR was sent ahead for today (next_available_on).
-- Safe to run more than once.
alter table public.menu_items add column if not exists next_available_on date;

drop policy if exists "menu_items: visible with their restaurant" on public.menu_items;
create policy "menu_items: visible with their restaurant" on public.menu_items
  for select to anon, authenticated using (
    public.is_admin()
    or (
      exists (select 1 from public.restaurants r where r.id = menu_items.restaurant_id and r.is_active)
      and (
        not menu_items.daily
        or menu_items.available_on = public.beirut_today()
        or menu_items.next_available_on = public.beirut_today()
      )
    )
  );

-- Admin switch: "off" takes the dish off today's menu whichever date put it there.
create or replace function public.set_dish_today(p_item uuid, p_on boolean)
returns date
language plpgsql security definer set search_path = public as $$
declare d date := public.beirut_today();
begin
  if not public.is_admin() then
    raise exception 'NOT_ALLOWED';
  end if;
  update public.menu_items
     set daily = true,
         available_on = case when p_on then d when available_on = d then null else available_on end,
         next_available_on = case when not p_on and next_available_on = d then null else next_available_on end
   where id = p_item;
  return case when p_on then d end;
end;
$$;
revoke all on function public.set_dish_today(uuid, boolean) from public, anon;
grant execute on function public.set_dish_today(uuid, boolean) to authenticated;
