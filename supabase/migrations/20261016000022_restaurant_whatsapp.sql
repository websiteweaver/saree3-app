-- Restaurants get a WhatsApp from 76 when a captain accepts an order for them.
-- Their number lives in a separate admin-only table: the restaurants table is
-- readable by customers, and a restaurant's phone must never reach the app.
create table if not exists public.restaurant_private (
  restaurant_id    uuid primary key references public.restaurants (id) on delete cascade,
  notify_whatsapp  text,            -- international digits, e.g. 9617xxxxxxx
  updated_at       timestamptz not null default now()
);
alter table public.restaurant_private enable row level security;
drop policy if exists "restaurant_private: admin only" on public.restaurant_private;
create policy "restaurant_private: admin only" on public.restaurant_private
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- The restaurants' own numbers are private, so they are not in this repo.
-- Run supabase/private/restaurant_whatsapp_numbers.sql (kept only on your computer)
-- or type them in Table Editor -> restaurant_private.
