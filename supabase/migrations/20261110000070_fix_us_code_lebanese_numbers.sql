-- Lebanese numbers saved with the US code (+1 3322067 = 03 322 067): the app took the customer for
-- someone abroad and hid cash on delivery. US/Canada numbers have 10 digits, so 7–8 digits after +1
-- are Lebanese.
select set_config('saree3.trusted', 'on', true);
update public.profiles set phone_number = '+961' || substr(phone_number, 3)
 where phone_number ~ '^\+1[0-9]{7,8}$';
update public.client_addresses set recipient_phone = '+961' || substr(recipient_phone, 3)
 where recipient_phone ~ '^\+1[0-9]{7,8}$';
