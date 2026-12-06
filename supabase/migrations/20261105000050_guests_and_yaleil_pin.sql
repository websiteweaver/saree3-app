-- Guests ("Enter as guest") browse restaurants and menus without an account.
-- Restaurants and menus are already readable without signing in; this gives them
-- only the customer-facing settings (offers, dollar rate, support numbers), not
-- pricing internals or captain shares.
create or replace function public.public_app_settings()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'first_order_free', first_order_free,
    'second_order_free', second_order_free,
    'usd_rate_lbp', usd_rate_lbp,
    'points_enabled', points_enabled,
    'support_whatsapp', support_whatsapp,
    'human_support_whatsapp', human_support_whatsapp,
    'main_phone', main_phone,
    'wa_agent_number', wa_agent_number,
    'tracking_base_url', tracking_base_url,
    'app_download_url', app_download_url
  ) from public.app_settings where id = 1;
$$;
grant execute on function public.public_app_settings() to anon, authenticated;

-- Ya Leil Ya Ein: exact pin of the shop on Hamra main street.
update public.restaurants set lat = 33.895836, lng = 35.478935 where slug = 'yaleil';

-- Partner invites from the API number are paid marketing messages: keep them to 5 a day.
-- The free way is Admin → Partners → "WhatsApp (free)", sent by hand from the team's own phone.
update public.app_settings set partner_invites_per_day = 5 where id = 1;

-- Restaurants set their own opening hours from their app (Beirut time; nulls = no fixed hours).
create or replace function public.restaurant_set_hours(p_restaurant uuid, p_opens time, p_closes time)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_restaurant_staff(p_restaurant) or public.is_admin()) then
    raise exception 'NOT_ALLOWED';
  end if;
  if (p_opens is null) <> (p_closes is null) then
    raise exception 'BOTH_TIMES';
  end if;
  update public.restaurants set opens_at = p_opens, closes_at = p_closes where id = p_restaurant;
  return true;
end;
$$;
grant execute on function public.restaurant_set_hours(uuid, time, time) to authenticated;
