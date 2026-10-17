-- ============================================================================
-- SAREE3 · account deletion (App Store 5.1.1(v) + Google Play User Data policy)
--
-- Deleting a user removes their profile, driver record, push tokens and receipts.
-- Completed orders are kept for accounting but detached from the person
-- (client_id / driver_id become null). Disclosed in the privacy policy.
-- ============================================================================

alter table public.orders alter column client_id drop not null;
alter table public.orders drop constraint if exists orders_client_id_fkey;
alter table public.orders
  add constraint orders_client_id_fkey foreign key (client_id)
  references public.profiles (id) on delete set null;

-- Checks whether the signed-in user may delete their account right now.
create or replace function public.account_deletion_blocker()
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_balance bigint;
begin
  if v_uid is null then
    return 'NOT_SIGNED_IN';
  end if;
  if exists (
    select 1 from public.orders
    where (client_id = v_uid or driver_id = v_uid) and status in ('PENDING', 'ASSIGNED', 'PICKED_UP')
  ) then
    return 'ACTIVE_ORDER';
  end if;
  select wallet_balance_lbp into v_balance from public.drivers where id = v_uid;
  if coalesce(v_balance, 0) <> 0 then
    return 'SETTLE_WALLET_FIRST';
  end if;
  return null;
end;
$$;
grant execute on function public.account_deletion_blocker() to authenticated;

-- Web deletion requests (for people who no longer have the app installed).
create table public.deletion_requests (
  id           bigint generated always as identity primary key,
  phone_number text not null,
  note         text,
  status       text not null default 'NEW' check (status in ('NEW', 'DONE', 'REJECTED')),
  created_at   timestamptz not null default now()
);
alter table public.deletion_requests enable row level security;
create policy "deletion requests: anyone can submit" on public.deletion_requests
  for insert to anon, authenticated with check (length(phone_number) between 7 and 20);
create policy "deletion requests: admin" on public.deletion_requests
  for all using (public.is_admin()) with check (public.is_admin());

-- "Created by" references must not block deleting a person.
alter table public.wallet_transactions drop constraint if exists wallet_transactions_created_by_fkey;
alter table public.wallet_transactions
  add constraint wallet_transactions_created_by_fkey foreign key (created_by)
  references public.profiles (id) on delete set null;
alter table public.broadcasts drop constraint if exists broadcasts_created_by_fkey;
alter table public.broadcasts
  add constraint broadcasts_created_by_fkey foreign key (created_by)
  references public.profiles (id) on delete set null;
