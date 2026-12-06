-- Order #5cbdd004 (La Tavola, Nov 9) was assigned by hand to Mohamad ali, but the delivery was
-- done by zabiassal. Move the order and its cash settlement (−2,753,500 L.L) to the right captain.
do $$
declare
  v_order  uuid := '5cbdd004-4265-4547-9c2c-725da038af55';
  v_wrong  uuid := '1da83297-8216-49df-83c0-86ad4b655013';  -- Mohamad ali
  v_right  uuid := '865898d6-5e9e-495c-ac83-f7782246126d';  -- zabiassal
  v_amount bigint;
begin
  -- Migrations run as a plain database user: mark this as a trusted (admin) change.
  perform set_config('saree3.trusted', 'on', true);
  select amount_lbp into v_amount from public.wallet_transactions
   where order_id = v_order and driver_id = v_wrong and kind = 'ORDER_SETTLEMENT';
  if v_amount is null then return; end if;  -- already corrected

  update public.orders set driver_id = v_right where id = v_order and driver_id = v_wrong;
  update public.wallet_transactions set driver_id = v_right, note = note || ' · moved from Mohamad ali'
   where order_id = v_order and driver_id = v_wrong;
  update public.drivers set wallet_balance_lbp = wallet_balance_lbp - v_amount where id = v_wrong;
  update public.drivers set wallet_balance_lbp = wallet_balance_lbp + v_amount where id = v_right;
end $$;
