-- The public website moved from saree3.netlify.app to saree3-app.com (Cloudflare).
-- Only rewrites values still pointing at the old address, so anything an admin
-- typed in by hand in Admin → Pricing is left alone.
alter table public.app_settings
  alter column tracking_base_url set default 'https://saree3-app.com/track.html',
  alter column app_download_url  set default 'https://saree3-app.com';

update public.app_settings set tracking_base_url = 'https://saree3-app.com/track.html'
  where tracking_base_url = 'https://saree3.netlify.app/track.html';
update public.app_settings set app_download_url = 'https://saree3-app.com'
  where app_download_url = 'https://saree3.netlify.app';
