-- "Buy for me" when the customer doesn't know the price: the order starts with only the delivery fee
-- (the amount is an optional estimate, blank = open budget). The captain buys, then enters the real
-- price; the order total (zz_orders_compute_total) and the captain's settlement follow it.

alter table public.orders add column if not exists is_budget boolean not null default false;
alter table public.orders add column if not exists budget_lbp bigint;

create or replace function public.orders_budget_default()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  -- Buy for me: the amount is only an optional estimate. Blank/0 = open budget (no limit).
  new.is_budget := coalesce(new.is_budget, false) and new.service_type = 'STORE_ORDER';
  new.budget_lbp := case when new.is_budget and coalesce(new.item_price_lbp, 0) > 0 then new.item_price_lbp else null end;
  return new;
end;
$$;

drop trigger if exists zzz_orders_budget on public.orders;
create trigger zzz_orders_budget before insert on public.orders
  for each row execute function public.orders_budget_default();

create or replace function public.driver_set_actual_price(p_order uuid, p_amount numeric, p_currency text default 'LBP')
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  o public.orders;
  v_rate numeric;
  v_lbp bigint;
begin
  select * into o from public.orders where id = p_order and driver_id = auth.uid() for update;
  if not found then raise exception 'NOT_ALLOWED'; end if;
  if not o.is_budget then raise exception 'NOT_BUDGET_ORDER'; end if;
  if o.status not in ('ASSIGNED', 'PICKED_UP') then raise exception 'ORDER_NOT_ACTIVE'; end if;
  -- Paid up front by Whish/OMT: the amount is already settled, so it stays as it is.
  if o.payment_method <> 'CASH' then raise exception 'ONLY_CASH'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'BAD_AMOUNT'; end if;

  select coalesce(usd_rate_lbp, 89500) into v_rate from public.app_settings where id = 1;
  v_lbp := case when upper(coalesce(p_currency, 'LBP')) = 'USD' then round(p_amount * v_rate) else round(p_amount) end;
  -- No hard limit: above the customer's estimate the app only warns the captain to call them first.

  update public.orders
     set item_price_lbp = v_lbp,
         item_price_amount = p_amount,
         item_currency = case when upper(coalesce(p_currency, 'LBP')) = 'USD' then 'USD' else 'LBP' end
   where id = o.id;
end;
$$;

revoke all on function public.driver_set_actual_price(uuid, numeric, text) from public;
grant execute on function public.driver_set_actual_price(uuid, numeric, text) to authenticated;
