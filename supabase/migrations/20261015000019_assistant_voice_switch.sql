-- Switch for the assistant's voice features (talking to it, and its spoken replies).
-- Both use OpenAI, which is paid separately; while it's off the app shows only
-- the type-your-request box. Turn on with:
--   update public.app_settings set assistant_voice = true where id = 1;
alter table public.app_settings add column if not exists assistant_voice boolean not null default false;
