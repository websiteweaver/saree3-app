-- Greater Beirut (Bourj Hammoud, Dekwaneh, Hazmieh, Dahieh, Choueifat, airport...) is now inside the delivery area.
update public.zones
set is_active = true
where region = 'GREATER_BEIRUT';
