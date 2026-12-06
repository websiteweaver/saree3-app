-- Help the driver find the door: the customer can attach a photo of the entrance and/or a short voice note
-- to the drop-off. Files live in a private bucket under <customer id>/…; only the customer, the driver
-- assigned to an order that points at the file, and admins can read them.
alter table public.orders
  add column if not exists dropoff_hint_photo text,
  add column if not exists dropoff_hint_voice text;

insert into storage.buckets (id, name, public)
values ('address-hints', 'address-hints', false)
on conflict (id) do nothing;

create policy "address-hints: customer uploads to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'address-hints' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "address-hints: owner, assigned driver or admin read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'address-hints'
    and (
      public.is_admin()
      or (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.orders o
        where o.driver_id = auth.uid()
          and (o.dropoff_hint_photo = objects.name or o.dropoff_hint_voice = objects.name)
      )
    )
  );
