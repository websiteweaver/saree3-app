-- The owner's own WhatsApp gets a copy of every message on the AI number (76) and of every new or
-- cancelled order (wa-webhook / notify-status → copyToTeam). Empty = no copies.
alter table public.app_settings
  add column if not exists team_copy_whatsapp text not null default '96170606980';
