-- ============================================================================
-- SAREE3 · shops/companies (merchant portal), monthly statements, driver-logged
-- shop orders, driver documents
-- ============================================================================

alter table public.merchants enable row level security;

create policy "merchants: read own or admin" on public.merchants
  for select using (id = auth.uid() or public.is_admin());
-- Approved shops are visible to drivers (to log an order at the counter).
create policy "merchants: approved visible to drivers" on public.merchants
  for select to authenticated using (
    is_approved and exists (select 1 from public.drivers d where d.id = auth.uid() and d.is_approved)
  );
create policy "merchants: update own basics" on public.merchants
  for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- Shops can't approve themselves or change their negotiated fee.
create or replace function public.merchants_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trusted() and (
       new.is_approved is distinct from old.is_approved
    or new.delivery_fee_override_lbp is distinct from old.delivery_fee_override_lbp) then
    raise exception 'Not allowed to change these merchant fields';
  end if;
  if new.lat is not null and new.lng is not null then
    new.zone_id := public.zone_for(new.lat, new.lng);
  end if;
  return new;
end;
$$;
create trigger merchants_guard before update on public.merchants
  for each row execute function public.merchants_guard();

create policy "orders: merchant reads own" on public.orders
  for select using (merchant_id = auth.uid());

-- Drivers see the shop name on their jobs.
create policy "merchants: visible on assigned orders" on public.merchants
  for select to authenticated using (
    exists (select 1 from public.orders o where o.merchant_id = merchants.id and o.driver_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Admin: approve a shop, set a negotiated fee
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_merchant(p_merchant_id uuid, p_approved boolean, p_fee_override_lbp bigint)
returns public.merchants
language plpgsql security definer set search_path = public as $$
declare v public.merchants;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  update public.merchants
     set is_approved = coalesce(p_approved, is_approved),
         delivery_fee_override_lbp = case when p_fee_override_lbp is null then delivery_fee_override_lbp
                                          when p_fee_override_lbp <= 0 then null
                                          else p_fee_override_lbp end
   where id = p_merchant_id
  returning * into v;
  return v;
end;
$$;
grant execute on function public.admin_set_merchant(uuid, boolean, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Driver logs a shop order at the counter (assigned to himself immediately)
-- ---------------------------------------------------------------------------
create or replace function public.driver_log_merchant_order(
  p_merchant_id uuid,
  p_dropoff_address text, p_dropoff_lat numeric, p_dropoff_lng numeric,
  p_recipient_name text, p_recipient_phone text,
  p_item_amount numeric, p_item_currency text, p_notes text
)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_m public.merchants;
  v_d public.drivers;
  v_order public.orders;
begin
  select * into v_d from public.drivers where id = auth.uid();
  if v_d.id is null or not v_d.is_approved or v_d.is_blocked then
    raise exception 'DRIVER_NOT_ONLINE';
  end if;
  if exists (select 1 from public.orders where driver_id = auth.uid() and status in ('ASSIGNED', 'PICKED_UP')) then
    raise exception 'FINISH_CURRENT_ORDER';
  end if;
  select * into v_m from public.merchants where id = p_merchant_id and is_approved;
  if v_m.id is null or v_m.lat is null then
    raise exception 'MERCHANT_PENDING_APPROVAL';
  end if;

  perform public.enter_trusted();
  insert into public.orders (
    client_id, service_type, pickup_address, pickup_lat, pickup_lng,
    dropoff_address, dropoff_lat, dropoff_lng, package_notes,
    recipient_name, recipient_phone, item_price_amount, item_currency,
    payment_method, driver_id, logged_by_driver
  ) values (
    v_m.id, 'PICKUP_DROPOFF', v_m.address, v_m.lat, v_m.lng,
    p_dropoff_address, p_dropoff_lat, p_dropoff_lng, p_notes,
    p_recipient_name, p_recipient_phone, coalesce(p_item_amount, 0), coalesce(p_item_currency, 'LBP'),
    'CASH', auth.uid(), true
  )
  returning * into v_order;
  return v_order;
end;
$$;
grant execute on function public.driver_log_merchant_order(uuid, text, numeric, numeric, text, text, numeric, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Monthly statement of account (كشف حساب شهري)
--   delivery_fees_lbp  : what the shop owes SAREE3 for deliveries
--   cash_collected_lbp : invoice cash drivers collected from the shop's customers
--   balance_lbp        : cash_collected − fees
--                        > 0 → SAREE3 pays the shop the difference
--                        < 0 → the shop pays SAREE3 the difference
-- ---------------------------------------------------------------------------
create or replace function public.merchant_statement(p_merchant_id uuid, p_month date)
returns table (
  merchant_id uuid, business_name text, month_start date,
  deliveries int, cancelled int,
  delivery_fees_lbp bigint, cash_collected_lbp bigint, balance_lbp bigint
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (date_trunc('month', p_month)::timestamp at time zone 'Asia/Beirut');
  v_to   timestamptz := ((date_trunc('month', p_month) + interval '1 month')::timestamp at time zone 'Asia/Beirut');
begin
  if not (public.is_service_role() or public.is_admin() or auth.uid() = p_merchant_id) then
    raise exception 'NOT_ALLOWED';
  end if;
  return query
  select m.id, m.business_name, date_trunc('month', p_month)::date,
         count(o.id) filter (where o.status = 'COMPLETED')::int,
         count(o.id) filter (where o.status = 'CANCELLED')::int,
         coalesce(sum(o.delivery_fee_lbp - o.discount_lbp) filter (where o.status = 'COMPLETED'), 0)::bigint,
         coalesce(sum(o.item_price_lbp) filter (where o.status = 'COMPLETED' and o.payment_method = 'CASH'), 0)::bigint,
         (coalesce(sum(o.item_price_lbp) filter (where o.status = 'COMPLETED' and o.payment_method = 'CASH'), 0)
          - coalesce(sum(o.delivery_fee_lbp - o.discount_lbp) filter (where o.status = 'COMPLETED'), 0))::bigint
    from public.merchants m
    left join public.orders o
      on o.merchant_id = m.id and o.created_at >= v_from and o.created_at < v_to
   where m.id = p_merchant_id
   group by m.id, m.business_name;
end;
$$;
grant execute on function public.merchant_statement(uuid, date) to authenticated;

create or replace function public.admin_merchant_statements(p_month date)
returns table (
  merchant_id uuid, business_name text, month_start date,
  deliveries int, cancelled int,
  delivery_fees_lbp bigint, cash_collected_lbp bigint, balance_lbp bigint
)
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  for r in select mm.id from public.merchants mm order by mm.business_name loop
    return query select * from public.merchant_statement(r.id, p_month);
  end loop;
end;
$$;
grant execute on function public.admin_merchant_statements(date) to authenticated;

-- ---------------------------------------------------------------------------
-- Driver documents (ID, licence, registration) — private bucket
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('driver-docs', 'driver-docs', false) on conflict do nothing;

create policy "driver-docs: owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'driver-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "driver-docs: owner or admin reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'driver-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

alter table public.merchants replica identity full;
alter publication supabase_realtime add table public.merchants;

-- Email every shop its statement for the previous month, on the 1st at 06:00 UTC (09:00 Beirut in summer).
select cron.schedule('saree3-monthly-statements', '0 6 1 * *',
  $$select public.call_edge_function('send-statements', jsonb_build_object('month', to_char(date_trunc('month', now() - interval '1 day'), 'YYYY-MM-DD')));$$);
