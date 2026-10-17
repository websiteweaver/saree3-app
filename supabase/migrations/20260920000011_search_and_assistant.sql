-- =============================================================================
-- 0011 · Search in the app (one box, like a search engine) + the voice assistant
--
--   • normalize_search(): Arabic-friendly folding (أ إ آ → ا, ة → ه, ى → ي, no
--     diacritics or tatweel) so «الحمرا», «الحمراء» and "hamra" all match.
--   • app_search(): the customer's own orders, areas, and the shops SAREE3 works
--     with. Security definer, but every row is filtered by who is asking.
--   • Only the shop's name and area are searchable — never its phone or email.
-- =============================================================================

create or replace function public.normalize_search(p text)
returns text
language sql immutable as $$
  select btrim(regexp_replace(
           regexp_replace(
             translate(lower(coalesce(p, '')), 'أإآٱىة', 'اااايه'),
             '[\u064B-\u0652\u0640]', '', 'g'),
           '\s+', ' ', 'g'))
$$;

create index if not exists zones_search_idx on public.zones (public.normalize_search(name_en));
create index if not exists orders_search_idx on public.orders (client_id, created_at desc);

-- One box for everything the customer can look for.
-- kind: 'order' | 'area' | 'shop'
create or replace function public.app_search(p_q text, p_limit int default 12)
returns table (kind text, id text, title text, subtitle text, extra jsonb, rank int)
language plpgsql stable security definer set search_path = public as $$
declare
  q text := public.normalize_search(p_q);
  v_uid uuid := auth.uid();
  v_admin boolean := public.is_admin();
begin
  if length(q) < 2 or v_uid is null then return; end if;

  return query
  -- the customer's own orders (admins see all): by reference, address, area, recipient or item
  select 'order',
         o.id::text,
         upper(left(o.id::text, 6)) || ' · ' || o.status,
         coalesce(nullif(o.package_notes, ''), o.store_name, '') || ' → ' || o.dropoff_address,
         jsonb_build_object('status', o.status, 'service_type', o.service_type, 'total_lbp', o.total_lbp,
                            'created_at', o.created_at, 'active', o.status in ('PENDING', 'ASSIGNED', 'PICKED_UP')),
         case when upper(left(o.id::text, 6)) = upper(btrim(p_q)) then 0
              when o.status in ('PENDING', 'ASSIGNED', 'PICKED_UP') then 1 else 2 end
    from public.orders o
    left join public.zones pz on pz.id = o.pickup_zone_id
    left join public.zones dz on dz.id = o.dropoff_zone_id
   where (v_admin or o.client_id = v_uid or o.merchant_id = v_uid or o.driver_id = v_uid)
     and (
       upper(left(o.id::text, 6)) like upper(btrim(p_q)) || '%'
       or public.normalize_search(o.pickup_address) like '%' || q || '%'
       or public.normalize_search(o.dropoff_address) like '%' || q || '%'
       or public.normalize_search(coalesce(o.package_notes, '')) like '%' || q || '%'
       or public.normalize_search(coalesce(o.store_name, '')) like '%' || q || '%'
       or public.normalize_search(coalesce(o.recipient_name, '')) like '%' || q || '%'
       or public.normalize_search(coalesce(pz.name_en, '') || ' ' || coalesce(pz.name_ar, '')) like '%' || q || '%'
       or public.normalize_search(coalesce(dz.name_en, '') || ' ' || coalesce(dz.name_ar, '')) like '%' || q || '%'
     )
   order by 6, o.created_at desc
   limit p_limit;

  return query
  -- areas: tap one to start an order from or to it
  select 'area', z.id, z.name_en || ' / ' || z.name_ar, z.region,
         jsonb_build_object('lat', z.center_lat, 'lng', z.center_lng, 'region', z.region,
                            'flat_price_lbp', z.flat_price_lbp),
         case when public.normalize_search(z.name_en) like q || '%'
                or public.normalize_search(z.name_ar) like q || '%' then 0 else 1 end
    from public.zones z
   where z.is_active
     and (public.normalize_search(z.name_en) like '%' || q || '%'
          or public.normalize_search(z.name_ar) like '%' || q || '%'
          or z.id like '%' || replace(q, ' ', '-') || '%')
   order by 6, z.name_en
   limit p_limit;

  return query
  -- shops and restaurants SAREE3 delivers for: name and area only
  select 'shop', m.id::text, m.business_name,
         coalesce(z.name_en || ' / ' || z.name_ar, m.address),
         jsonb_build_object('lat', m.lat, 'lng', m.lng, 'address', m.address),
         case when public.normalize_search(m.business_name) like q || '%' then 0 else 1 end
    from public.merchants m
    left join public.zones z on z.id = public.zone_for(m.lat, m.lng)
   where m.is_approved
     and (public.normalize_search(m.business_name) like '%' || q || '%'
          or public.normalize_search(coalesce(m.address, '')) like '%' || q || '%')
   order by 6, m.business_name
   limit p_limit;
end;
$$;

revoke all on function public.app_search(text, int) from public, anon;
grant execute on function public.app_search(text, int) to authenticated, service_role;
grant execute on function public.normalize_search(text) to authenticated, anon, service_role;
