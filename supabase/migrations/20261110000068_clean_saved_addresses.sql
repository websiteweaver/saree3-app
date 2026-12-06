-- Saved places with a placeholder typed as the building/floor ("Building", "bldg", "-", "مبنى"):
-- cleared, so the next order asks for the real one instead of sending the captain to "Building".
update public.client_addresses set building = null
 where btrim(building) ~* '^(building|bldg|bld|the building|n/?a|none|no|x+|-+|\.+|test|مبنى|بناية|بنايه|البناية|لا|لا يوجد)$';
update public.client_addresses set floor = null
 where btrim(floor) ~* '^(floor|n/?a|none|x+|-+|\.+|test|طابق|لا)$';
