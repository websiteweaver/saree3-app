-- Pharmacies switched off everywhere (Apple guideline 5.1.1(ix): ordering medicine needs an organization account).
-- Nothing is deleted: the pharmacy pages, their chats and the Ministry price list stay in the database.
-- To bring them back: update public.restaurants set is_active = true where kind = 'pharmacy';  (and PHARMACY_HIDDEN = false in the app).
update public.restaurants set is_active = false where kind = 'pharmacy';
