-- Spoken replies of the in-app assistant (short MP3s, private; the app gets a
-- 10-minute signed link). Only the edge function (service role) writes here,
-- and it keeps just each customer's latest reply.
insert into storage.buckets (id, name, public) values ('assistant-audio', 'assistant-audio', false) on conflict do nothing;
