-- A restaurant can add a short video to its offer (the reel it posted). Shown on the customer home
-- screen in the "🔥 Offers" row and on the restaurant's page. Stored in the public restaurants bucket
-- under <slug>/offers/ (the restaurant's own folder, migration 052).
alter table public.menu_offers add column if not exists video_path text;
