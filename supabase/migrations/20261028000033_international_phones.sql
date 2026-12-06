-- ============================================================================
-- SAREE3 · phone numbers from any country
--
-- The app now lets people pick a country for a phone number (Lebanese families
-- abroad ordering a gift, a recipient with a foreign number…) and saves it as
-- "+<country code><number>". WhatsApp updates go to that exact number.
-- Numbers typed without a code are still Lebanese, as before.
-- ============================================================================

create or replace function public.normalize_lb_phone(p text)
returns text
language sql immutable as $$
  select case
    when d is null or length(d) < 7 then null
    -- "+33 6 12 34 56 78" / "0033 6…": already international, keep the country.
    when intl and length(d) >= 8 then d
    when d like '961%' and length(d) >= 10 then d
    when d like '0%' then '961' || substr(d, 2)
    else '961' || d
  end
  from (
    select
      nullif(regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^00', ''), '') as d,
      (btrim(coalesce(p, '')) like '+%' or btrim(coalesce(p, '')) like '00%') as intl
  ) x
$$;
