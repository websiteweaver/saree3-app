-- Admin "Mark delivered": closes an order the captain delivered but couldn't
-- slide to "Complete" (e.g. the slider was hidden under Android's buttons).
-- While an order stays ASSIGNED / PICKED_UP the captain counts as busy and gets
-- no new orders, so this frees him. It settles the wallet exactly like the
-- captain's own "Complete" would (driver 75% / SAREE3 25%, cash collected).
create or replace function public.admin_complete_order(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'NOT_ADMIN';
  end if;

  update public.orders
     set status         = 'COMPLETED',
         picked_up_at   = coalesce(picked_up_at, now()),
         arrived_at     = coalesce(arrived_at, now()),
         completed_at   = now(),
         payment_status = case when payment_method = 'CASH' then 'PAID' else payment_status end
   where id = p_order_id
     and status in ('ASSIGNED', 'PICKED_UP')
     and driver_id is not null
  returning * into v_order;

  if v_order.id is null then
    raise exception 'INVALID_STEP';
  end if;

  perform public.settle_completed_order(v_order);
  return v_order;
end;
$$;
revoke all on function public.admin_complete_order(uuid) from public, anon;
grant execute on function public.admin_complete_order(uuid) to authenticated;
