-- One weekly "new dishes" notification (instead of one per dish, so customers are never flooded).
-- Lists the restaurants that added new regular dishes in the last 7 days (daily dishes and
-- restaurants that just launched are left out: new stores already have their own announcement).

create or replace function public.send_new_dishes_digest()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_names_ar text;
  v_names_en text;
  v_one uuid;
  v_n int;
  v_b bigint;
begin
  select string_agg(x.name_ar, '، ' order by x.cnt desc), string_agg(x.name, ', ' order by x.cnt desc),
         case when count(*) = 1 then min(x.id::text)::uuid end, count(*)
    into v_names_ar, v_names_en, v_one, v_n
    from (
      select r.id, coalesce(r.name_ar, r.name) name_ar, r.name, count(*) cnt
        from public.menu_items i join public.restaurants r on r.id = i.restaurant_id
       where i.created_at > now() - interval '7 days'
         and coalesce(i.daily, false) = false and coalesce(i.is_archived, false) = false and i.is_available
         and r.is_active and r.created_at < now() - interval '7 days'
       group by r.id, r.name_ar, r.name
       order by cnt desc limit 4
    ) x;
  if coalesce(v_n, 0) = 0 then return 0; end if;
  insert into public.broadcasts (audience, title_ar, body_ar, title_en, body_en, send_push, send_whatsapp, restaurant_id, automatic)
  values ('CLIENTS', '😋 أصناف جديدة على سريع', 'جديد لدى ' || v_names_ar || ' · تصفّحوا القائمة',
          '😋 New dishes on SAREE3', 'New at ' || v_names_en || ' · check the menu', true, false, v_one, true)
  returning id into v_b;
  perform public.call_edge_function('broadcast', jsonb_build_object('broadcast_id', v_b));
  return 1;
end;
$$;

-- Thursdays 17:00 Beirut (15:00 UTC in winter).
select cron.schedule('saree3-new-dishes', '0 15 * * 4', $$select public.send_new_dishes_digest();$$);
