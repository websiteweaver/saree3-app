-- Chat between a customer and a place (pharmacies first): "how much is this?", "do you have it?".
-- One conversation per customer per place. The place answers from its restaurant/shop app; both
-- sides get an app notification for each new message (place-chat edge function). No phone numbers.
create table if not exists public.place_chats (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants (id) on delete cascade,
  client_id       uuid not null references public.profiles (id) on delete cascade,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  client_read_at  timestamptz not null default now(),
  place_read_at   timestamptz not null default 'epoch',
  unique (restaurant_id, client_id)
);
create table if not exists public.place_messages (
  id          bigint generated always as identity primary key,
  chat_id     uuid not null references public.place_chats (id) on delete cascade,
  sender_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  from_place  boolean not null default false,
  body        text not null check (length(btrim(body)) between 1 and 1000),
  created_at  timestamptz not null default now()
);
create index if not exists place_messages_chat on public.place_messages (chat_id, created_at);

create or replace function public.is_place_staff(p_restaurant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.restaurant_staff where restaurant_id = p_restaurant and profile_id = auth.uid());
$$;

alter table public.place_chats enable row level security;
alter table public.place_messages enable row level security;
drop policy if exists place_chats_read on public.place_chats;
create policy place_chats_read on public.place_chats for select to authenticated
  using (client_id = auth.uid() or public.is_place_staff(restaurant_id) or public.is_admin());
drop policy if exists place_messages_read on public.place_messages;
create policy place_messages_read on public.place_messages for select to authenticated
  using (exists (select 1 from public.place_chats c where c.id = chat_id
                  and (c.client_id = auth.uid() or public.is_place_staff(c.restaurant_id) or public.is_admin())));

-- Open (or reuse) my chat with a place.
create or replace function public.open_place_chat(p_restaurant uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'NOT_ALLOWED'; end if;
  insert into public.place_chats (restaurant_id, client_id) values (p_restaurant, auth.uid())
  on conflict (restaurant_id, client_id) do update set client_read_at = now()
  returning id into v;
  return v;
end;
$$;

-- Send: the customer, or the place's staff (marked from_place).
create or replace function public.send_place_message(p_chat uuid, p_body text)
returns bigint language plpgsql security definer set search_path = public as $$
declare c public.place_chats; v bigint; staff boolean;
begin
  select * into c from public.place_chats where id = p_chat;
  if c.id is null then raise exception 'NOT_ALLOWED'; end if;
  staff := public.is_place_staff(c.restaurant_id) or public.is_admin();
  if c.client_id <> auth.uid() and not staff then raise exception 'NOT_ALLOWED'; end if;
  insert into public.place_messages (chat_id, sender_id, from_place, body)
  values (p_chat, auth.uid(), c.client_id <> auth.uid(), btrim(p_body)) returning id into v;
  update public.place_chats set last_message_at = now(),
         client_read_at = case when c.client_id = auth.uid() then now() else client_read_at end,
         place_read_at  = case when c.client_id <> auth.uid() then now() else place_read_at end
   where id = p_chat;
  perform public.call_edge_function('place-chat', jsonb_build_object('message_id', v));
  return v;
end;
$$;

create or replace function public.read_place_chat(p_chat uuid)
returns void language sql security definer set search_path = public as $$
  update public.place_chats set
    client_read_at = case when client_id = auth.uid() then now() else client_read_at end,
    place_read_at  = case when client_id <> auth.uid() and (public.is_place_staff(restaurant_id) or public.is_admin()) then now() else place_read_at end
  where id = p_chat;
$$;

-- The place's inbox: one row per customer, newest first, with unread counts.
create or replace function public.place_inbox()
returns table (chat_id uuid, restaurant_id uuid, client_name text, last_body text, last_at timestamptz, unread int)
language sql stable security definer set search_path = public as $$
  select c.id, c.restaurant_id, nullif(split_part(coalesce(p.full_name, ''), ' ', 1), ''),
         (select m.body from public.place_messages m where m.chat_id = c.id order by m.id desc limit 1),
         c.last_message_at,
         (select count(*)::int from public.place_messages m where m.chat_id = c.id and not m.from_place and m.created_at > c.place_read_at)
    from public.place_chats c join public.profiles p on p.id = c.client_id
   where public.is_place_staff(c.restaurant_id) or public.is_admin()
   order by c.last_message_at desc
   limit 100;
$$;

revoke all on function public.open_place_chat(uuid), public.send_place_message(uuid, text),
  public.read_place_chat(uuid), public.place_inbox() from public, anon;
grant execute on function public.open_place_chat(uuid), public.send_place_message(uuid, text),
  public.read_place_chat(uuid), public.place_inbox() to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.place_messages; exception when duplicate_object then null; end;
  end if;
end $$;
