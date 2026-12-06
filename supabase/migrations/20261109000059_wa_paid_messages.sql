-- Know what WhatsApp costs: every template Meta charges (marketing always; utility outside the
-- 24-hour window) is marked billable, and Admin shows this month's count.
alter table public.wa_messages add column if not exists billable boolean not null default false;

-- This month so far: marketing templates were always charged.
update public.wa_messages set billable = true
 where kind = 'template' and category = 'marketing' and direction = 'out' and status <> 'failed'
   and created_at >= date_trunc('month', now());

create or replace function public.wa_paid_this_month()
returns table (paid bigint, marketing bigint, utility bigint)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where billable),
         count(*) filter (where billable and category = 'marketing'),
         count(*) filter (where billable and category <> 'marketing')
    from public.wa_messages
   where direction = 'out' and created_at >= date_trunc('month', now() at time zone 'Asia/Beirut')
     and (public.is_admin() or public.is_service_role());
$$;
grant execute on function public.wa_paid_this_month() to authenticated;
