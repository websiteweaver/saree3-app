-- Every push the order-status function sends, per audience (customer / captain / admin),
-- with Expo's answer and the delivery receipt a few seconds later. For tracing missed pushes.
create table if not exists public.push_log (
  id         bigint generated always as identity primary key,
  order_id   uuid,
  step       text,
  audience   text,
  devices    int,
  sent       int,
  errors     text[],
  receipts   text[],
  created_at timestamptz not null default now()
);
alter table public.push_log enable row level security;
-- No policies: only the service role (edge functions) and the SQL editor can read or write it.
create index if not exists push_log_created_idx on public.push_log (created_at desc);
