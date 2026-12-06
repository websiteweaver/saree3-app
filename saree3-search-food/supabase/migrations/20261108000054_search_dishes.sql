-- Search finds food and products too, not only places (like other delivery apps):
-- "burger", "pizza", "panadol", "شاورما" → the dishes/products and the restaurants/shops that have them.
-- Open to guests. Hidden daily dishes (not on today's menu) are left out, sold-out ones come last.
create or replace function public.search_dishes(p_q text, p_limit int default 30)
returns table (kind text, restaurant_id uuid, restaurant_name text, restaurant_name_ar text, logo_path text,
               item_id uuid, name text, name_en text, category text, price_lbp bigint, image_path text, is_available boolean)
language sql stable security definer set search_path = public as $$
  with q as (select public.normalize_search(p_q) s, public.beirut_today() today)
  (select 'restaurant', r.id, r.name, r.name_ar, r.logo_path, null::uuid, null, null, r.kind, null::bigint, null, coalesce(r.is_open, true)
     from public.restaurants r, q
    where r.is_active and length(q.s) >= 2
      and (public.normalize_search(r.name) like '%' || q.s || '%' or public.normalize_search(r.name_ar) like '%' || q.s || '%'
           or public.normalize_search(coalesce(r.tagline, '')) like '%' || q.s || '%')
    order by r.sort limit 8)
  union all
  (select 'item', r.id, r.name, r.name_ar, r.logo_path, m.id, m.name, m.name_en, coalesce(m.category_en, m.category), m.price_lbp, m.image_path, m.is_available
     from public.menu_items m join public.restaurants r on r.id = m.restaurant_id, q
    where r.is_active and length(q.s) >= 2
      and (not m.daily or m.available_on = q.today or m.next_available_on = q.today)
      and (public.normalize_search(m.name) like '%' || q.s || '%'
           or public.normalize_search(coalesce(m.name_en, '')) like '%' || q.s || '%'
           or public.normalize_search(coalesce(m.category, '')) like '%' || q.s || '%'
           or public.normalize_search(coalesce(m.category_en, '')) like '%' || q.s || '%'
           or public.normalize_search(coalesce(m.description, '')) like '%' || q.s || '%')
    order by m.is_available desc,
             (public.normalize_search(m.name) like q.s || '%' or public.normalize_search(coalesce(m.name_en, '')) like q.s || '%') desc,
             r.sort, m.sort
    limit greatest(1, least(p_limit, 60)));
$$;
grant execute on function public.search_dishes(text, int) to anon, authenticated;
