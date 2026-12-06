-- Captains can be paid BY THE HOUR instead of by the delivery (the admin switches it in
-- Pricing and sets the rate). Early on there are few captains and little work, so a fixed
-- hourly rate is fairer than a share of each delivery fee.
--   * Off (default): nothing changes, captains keep their share of each delivery fee.
--   * On: for every completed delivery the captain earns  hours worked on it x hourly rate.
--     Hours run from when the captain accepted the order until it was delivered.
-- The customer's price is not affected.

alter table public.app_settings add column if not exists driver_pay_hourly boolean not null default false;
alter table public.app_settings add column if not exists driver_hourly_usd numeric;

create or replace function public.settle_completed_order(p_order public.orders)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_payout bigint := p_order.driver_payout_lbp;
  v_entitled bigint;
  v_cash bigint;
  v_electronic bigint;
  s public.app_settings;
  v_hours numeric;
begin
  select * into s from public.app_settings where id = 1;

  if coalesce(s.driver_pay_hourly, false) and coalesce(s.driver_hourly_usd, 0) > 0 and p_order.driver_id is not null then
    v_hours := greatest(0, extract(epoch from (coalesce(p_order.completed_at, now()) - coalesce(p_order.assigned_at, p_order.created_at)))) / 3600.0;
    -- rounded to the nearest 1,000 L.L
    v_payout := round(v_hours * s.driver_hourly_usd * coalesce(s.usd_rate_lbp, 89500) / 1000.0) * 1000;
    update public.orders
       set driver_payout_lbp = v_payout,
           commission_lbp = (coalesce(p_order.delivery_fee_lbp, 0) - coalesce(p_order.discount_lbp, 0)) - v_payout
     where id = p_order.id;
  end if;

  v_entitled := v_payout + p_order.tip_lbp
              + case when p_order.service_type = 'STORE_ORDER' then p_order.item_price_lbp else 0 end;
  v_cash       := case when p_order.payment_method = 'CASH' then p_order.total_lbp else 0 end;
  v_electronic := case when p_order.payment_method <> 'CASH' then p_order.total_lbp else 0 end;

  perform public.apply_wallet_tx(
    p_order.driver_id, p_order.id, 'ORDER_SETTLEMENT', v_entitled - v_cash, v_cash, v_electronic,
    format('%s · %s', p_order.service_type, p_order.payment_method)
  );
end;
$$;
