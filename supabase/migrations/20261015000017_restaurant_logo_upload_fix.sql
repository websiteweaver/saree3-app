-- Logo upload from the admin app failed with "new row violates row-level security policy".
-- The app uploads with upsert, and Supabase Storage needs a SELECT policy as well as
-- INSERT/UPDATE for that. Logos are public anyway, so anyone may read this bucket.
drop policy if exists "restaurants bucket: anyone reads" on storage.objects;
create policy "restaurants bucket: anyone reads" on storage.objects
  for select to anon, authenticated using (bucket_id = 'restaurants');
