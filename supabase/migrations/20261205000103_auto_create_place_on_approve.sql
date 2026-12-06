alter table public.merchants add column if not exists place_kind text not null default 'restaurant';
alter table public.merchants drop constraint if exists merchants_place_kind_check;
alter table public.merchants add constraint merchants_place_kind_check check (place_kind in ('restaurant','bakery','butcher','shop','laundry'));
alter table public.restaurants add column if not exists auto_created boolean not null default false;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_type text; v_kind text;
begin
  v_type := coalesce(nullif(m ->> 'account_type', ''), 'client');
  if v_type not in ('client', 'driver', 'company') then v_type := 'client'; end if;
  insert into public.profiles (id, full_name, email, phone_number, role, language)
  values (new.id, coalesce(m ->> 'full_name', m ->> 'contact_name', ''), new.email,
    coalesce(nullif(m ->> 'phone_number', ''), new.phone), v_type,
    case when m ->> 'language' = 'en' then 'en' else 'ar' end)
  on conflict (id) do nothing;
  if v_type = 'driver' then
    insert into public.drivers (id, vehicle_type, plate_number)
    values (new.id,
      case when m ->> 'vehicle_type' in ('motorcycle', 'car', 'van') then m ->> 'vehicle_type' else 'motorcycle' end,
      nullif(m ->> 'plate_number', ''))
    on conflict (id) do nothing;
  elsif v_type = 'company' then
    v_kind := case when m ->> 'place_kind' in ('restaurant','bakery','butcher','shop','laundry') then m ->> 'place_kind' else 'restaurant' end;
    insert into public.merchants (id, business_name, contact_name, phone, email, address, lat, lng, zone_id, place_kind)
    values (new.id,
      coalesce(nullif(m ->> 'business_name', ''), 'Business'),
      coalesce(nullif(m ->> 'contact_name', ''), coalesce(m ->> 'full_name', '')),
      coalesce(nullif(m ->> 'phone_number', ''), new.phone, ''),
      new.email,
      coalesce(nullif(m ->> 'address', ''), '—'),
      nullif(m ->> 'lat', '')::numeric,
      nullif(m ->> 'lng', '')::numeric,
      case when nullif(m ->> 'lat', '') is not null then public.zone_for((m ->> 'lat')::numeric, (m ->> 'lng')::numeric) end,
      v_kind)
    on conflict (id) do nothing;
  end if;
  return new;
end;
$f$;

-- On approval: create the place (inactive) + staff link automatically.
create or replace function public.merchant_approved_create_place() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_slug text; v_base text; v_id uuid; n int := 0;
begin
  if not (new.is_approved and (tg_op = 'INSERT' or not coalesce(old.is_approved, false))) then return new; end if;
  if exists (select 1 from public.restaurants where merchant_id = new.id) then return new; end if;
  v_base := trim(both '-' from regexp_replace(lower(new.business_name), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then v_base := 'place'; end if;
  v_slug := v_base;
  while exists (select 1 from public.restaurants where slug = v_slug) loop n := n + 1; v_slug := v_base || '-' || n; end loop;
  insert into public.restaurants (slug, name, name_ar, address, lat, lng, is_active, kind, flow, merchant_id, auto_created)
  values (v_slug, new.business_name, new.business_name, new.address, new.lat, new.lng, false,
    case when new.place_kind in ('restaurant','bakery') then new.place_kind else 'shop' end,
    case when new.place_kind = 'laundry' then 'laundry' else 'delivery' end, new.id, true)
  returning id into v_id;
  insert into public.restaurant_staff (restaurant_id, profile_id) values (v_id, new.id) on conflict do nothing;
  return new;
end;
$f$;
drop trigger if exists merchants_approved_create_place on public.merchants;
create trigger merchants_approved_create_place after insert or update of is_approved on public.merchants
for each row execute function public.merchant_approved_create_place();

-- The place goes live by itself once its first menu item is added.
create or replace function public.auto_activate_place() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  update public.restaurants set is_active = true where id = new.restaurant_id and auto_created and not is_active;
  return new;
end;
$f$;
drop trigger if exists menu_items_auto_activate_place on public.menu_items;
create trigger menu_items_auto_activate_place after insert on public.menu_items
for each row execute function public.auto_activate_place();
