-- Every account number stored the same way (+<code><number>), whatever was typed or wherever it was
-- saved from. Wrong shapes made the app think Lebanese customers were abroad (no cash on delivery).
create or replace function public.clean_phone(p text)
returns text language plpgsql immutable set search_path = public as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d = '' then return null; end if;
  if p !~ '^\s*(\+|00)' then
    if d ~ '^961[0-9]{7,8}$' then return '+' || d; end if;          -- 96181430283
    if d ~ '^0?[0-9]{7,8}$' then return '+961' || ltrim(d, '0'); end if; -- 03 322 067 / 81430283
    return '+' || d;
  end if;
  if p ~ '^\s*00' then d := substr(d, 3); end if;
  if d ~ '^1[0-9]{7,8}$' then return '+961' || substr(d, 2); end if;      -- +1 3322067 (Lebanese)
  if d ~ '^961[2-9][0-9]{9}$' then return '+1' || substr(d, 4); end if;  -- +961 650 499 2804 (US number)
  if d ~ '^9610[0-9]{7,8}$' then return '+961' || substr(d, 5); end if;   -- +961 03 322 067
  return '+' || d;
end;
$$;

create or replace function public.profiles_clean_phone()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.phone_number is distinct from (case when tg_op = 'UPDATE' then old.phone_number end) then
    new.phone_number := public.clean_phone(new.phone_number);
  end if;
  return new;
end;
$$;
drop trigger if exists aa_profiles_clean_phone on public.profiles;
create trigger aa_profiles_clean_phone before insert or update of phone_number on public.profiles
  for each row execute function public.profiles_clean_phone();

select set_config('saree3.trusted', 'on', true);
update public.profiles set phone_number = public.clean_phone(phone_number)
 where phone_number is not null and phone_number is distinct from public.clean_phone(phone_number);
