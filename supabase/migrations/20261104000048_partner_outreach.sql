-- Partner outreach: shops, restaurants, supermarkets, laundries… found on Google Maps,
-- invited to join SAREE3 by WhatsApp (template saree3_partner_invite from the AI number)
-- and by email (sent by hand from appsaree3@gmail.com).
-- Admin → Partners lists them; the partner-outreach function sends the WhatsApp invites,
-- a few a day, and wa-webhook hands every reply to the team.

create table if not exists public.partner_leads (
  id             bigint generated always as identity primary key,
  name           text not null,
  category       text,                 -- what Google Maps calls it ("Supermarket", "Laundry"…)
  kind           text not null default 'shop',  -- the search it came from: restaurant, supermarket, pharmacy…
  city           text,
  address        text,
  phone          text,                 -- as listed
  wa_phone       text,                 -- 961XXXXXXXX when the listed number is a Lebanese mobile
  email          text,
  website        text,
  maps_url       text unique,
  rating         numeric(2, 1),
  reviews        int not null default 0,
  status         text not null default 'new'
                 check (status in ('new', 'sent', 'failed', 'replied', 'interested', 'not_interested', 'joined', 'opted_out', 'skip')),
  contact_id     bigint references public.contacts (id) on delete set null,
  wa_sent_at     timestamptz,
  email_sent_at  timestamptz,
  replied_at     timestamptz,
  last_reply     text,
  error          text,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists partner_leads_status on public.partner_leads (status);
create index if not exists partner_leads_contact on public.partner_leads (contact_id);

alter table public.partner_leads enable row level security;
drop policy if exists "partner_leads: admin only" on public.partner_leads;
create policy "partner_leads: admin only" on public.partner_leads
  for all using (public.is_admin()) with check (public.is_admin());

-- How many WhatsApp invites may go out in 24 hours. Cold messages that get blocked or
-- reported lower the number's quality rating, and that number also takes customer orders.
alter table public.app_settings
  add column if not exists partner_invites_per_day int not null default 20
    check (partner_invites_per_day between 0 and 200);

-- 961XXXXXXXX for a Lebanese mobile (03, 70, 71, 76, 78, 79, 81), otherwise null.
-- Landlines (01, 04, 05, 06, 07, 08, 09) have no WhatsApp as a rule.
create or replace function public.lb_mobile(raw text)
returns text language sql immutable as $$
  with d as (select regexp_replace(coalesce(raw, ''), '\D', '', 'g') as n),
       l as (select case when n like '961%' then substr(n, 4) when n like '0%' then substr(n, 2) else n end as n from d)
  select case
    when n ~ '^3[0-9]{6}$' then '961' || n
    when n ~ '^(70|71|76|78|79|81)[0-9]{6}$' then '961' || n
    else null end
  from l;
$$;
