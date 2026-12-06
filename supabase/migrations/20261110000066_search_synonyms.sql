-- Search finds food by what it IS, in any language: "coffee" also finds قهوة / nescafe / cappuccino on
-- every menu, "drinks" finds the Drinks sections, "djej" finds دجاج. Groups are editable rows.
create table if not exists public.search_groups (
  id serial primary key,
  words text[] not null
);
alter table public.search_groups enable row level security;
drop policy if exists search_groups_read on public.search_groups;
create policy search_groups_read on public.search_groups for select using (true);
drop policy if exists search_groups_admin on public.search_groups;
create policy search_groups_admin on public.search_groups for all using (public.is_admin()) with check (public.is_admin());

truncate public.search_groups;
insert into public.search_groups (words) values
  (array['coffee','cafe','café','قهوة','قهوه','ahwe','ahweh','2ahwe','kahwa','espresso','اسبريسو','nescafe','نسكافيه','نسكافه','cappuccino','كابتشينو','كابوتشينو','latte','لاتيه','americano','امريكانو','mocha','موكا','macchiato','frappe','فرابيه','iced coffee']),
  (array['tea','شاي','chai','shay','green tea','شاي اخضر','زهورات','zhourat']),
  (array['drinks','drink','beverages','beverage','مشروبات','مشروب','مرطبات','soft drinks','cold drinks','hot drinks','soda','مشروبات ساخنة','مشروبات باردة']),
  (array['juice','juices','عصير','عصائر','fresh juice','cocktail','كوكتيل','smoothie','lemonade','ليموناضة','ليموناده']),
  (array['water','مي','مياه','ماء','mayy']),
  (array['pepsi','بيبسي','cola','كولا','coca cola','7up','سفن اب','mirinda','ميرندا']),
  (array['laban','لبن','ayran','عيران','yogurt drink']),
  (array['burger','burgers','برغر','برجر','همبرغر']),
  (array['pizza','بيتزا']),
  (array['shawarma','shawerma','شاورما','شاورمه']),
  (array['chicken','دجاج','جاج','فروج','djej','farrouj','frouj','poulet']),
  (array['meat','لحمة','لحم','la7me','beef','steak','ستيك']),
  (array['fish','سمك','samak','seafood','sayadieh','صيادية']),
  (array['dessert','desserts','sweets','حلويات','حلو','حلا','cake','كيك','كاتو','brownie','براوني','ice cream','بوظة','ايس كريم','jello','جيلو']),
  (array['salad','salads','سلطة','سلطات','salata','tabbouleh','تبولة','fattoush','فتوش']),
  (array['breakfast','فطور','ترويقة','terwi2a','manakish','manakeesh','مناقيش','منقوشة','man2ouche']),
  (array['fries','french fries','بطاطا','batata','potato']),
  (array['sandwich','sandwiches','سندويش','سندويشات','wrap','wraps','عروس']),
  (array['pasta','باستا','معكرونة','معكرونه','spaghetti','سباغيتي','lasagna','لازانيا']),
  (array['rice','رز','ارز','riz']),
  (array['grill','grills','مشاوي','مشويات','kebab','كباب','kafta','كفتة','tawouk','طاووق','shish']),
  (array['sushi','سوشي']),
  (array['appetizers','starters','مقبلات','mezze','مازة','مازه']),
  (array['soup','شوربة','شوربه','soupe']);

-- The words a search stands for: itself + every word of a group it matches (whole word, or the
-- start of one for 3+ letters: "coff" → coffee group).
create or replace function public.search_terms(p_q text)
returns text[] language sql stable set search_path = public as $$
  with q as (select public.normalize_search(p_q) s)
  select array_agg(distinct t) from (
    select q.s t from q where length(q.s) >= 2
    union
    select public.normalize_search(w) from public.search_groups g cross join q cross join unnest(g.words) w
     where length(q.s) >= 2 and exists (
       select 1 from unnest(g.words) x
        where public.normalize_search(x) = q.s
           or (length(q.s) >= 3 and public.normalize_search(x) like q.s || '%'))
  ) z;
$$;

-- Does text contain the term? Short Latin words only at the start of a word ("tea" ≠ "steak").
create or replace function public.search_hit(p_text text, p_term text)
returns boolean language sql immutable set search_path = public as $$
  select case
    when p_term ~ '^[a-z0-9 ]{1,4}$' then public.normalize_search(p_text) ~ ('(^|[^a-z0-9])' || p_term)
    else public.normalize_search(p_text) like '%' || p_term || '%'
  end;
$$;

create or replace function public.search_dishes(p_q text, p_limit int default 30)
returns table (kind text, restaurant_id uuid, restaurant_name text, restaurant_name_ar text, logo_path text,
               item_id uuid, name text, name_en text, category text, price_lbp bigint, image_path text, is_available boolean)
language sql stable security definer set search_path = public as $$
  with q as (select public.normalize_search(p_q) s, public.beirut_today() today, coalesce(public.search_terms(p_q), '{}') terms)
  (select 'restaurant', r.id, r.name, r.name_ar, r.logo_path, null::uuid, null, null, r.kind, null::bigint, null, coalesce(r.is_open, true)
     from public.restaurants r, q
    where r.is_active and length(q.s) >= 2
      and exists (select 1 from unnest(q.terms) t
                   where public.search_hit(r.name, t) or public.search_hit(r.name_ar, t) or public.search_hit(coalesce(r.tagline, ''), t))
    order by r.sort limit 8)
  union all
  (select 'item', r.id, r.name, r.name_ar, r.logo_path, m.id, m.name, m.name_en, coalesce(m.category_en, m.category), m.price_lbp, m.image_path, m.is_available
     from public.menu_items m join public.restaurants r on r.id = m.restaurant_id, q
    where r.is_active and length(q.s) >= 2
      and (not m.daily or m.available_on = q.today or m.next_available_on = q.today)
      and exists (select 1 from unnest(q.terms) t
                   where public.search_hit(m.name, t) or public.search_hit(coalesce(m.name_en, ''), t)
                      or public.search_hit(coalesce(m.category, ''), t) or public.search_hit(coalesce(m.category_en, ''), t)
                      or public.search_hit(coalesce(m.description, ''), t))
    order by m.is_available desc,
             -- the exact word typed first, then its synonyms
             (public.normalize_search(m.name) like '%' || q.s || '%' or public.normalize_search(coalesce(m.name_en, '')) like '%' || q.s || '%') desc,
             r.sort, m.sort
    limit greatest(1, least(p_limit, 60)));
$$;
grant execute on function public.search_dishes(text, int) to anon, authenticated;
grant execute on function public.search_terms(text) to anon, authenticated;
grant execute on function public.search_hit(text, text) to anon, authenticated;
