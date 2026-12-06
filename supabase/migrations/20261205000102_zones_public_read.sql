-- The delivery areas are public (names + centre): the sign-up screen (signed out) must list them.
drop policy if exists "zones: public read active" on public.zones;
create policy "zones: public read active" on public.zones for select to anon using (is_active);
grant select on public.zones to anon;
