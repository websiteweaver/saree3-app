-- A poster can point at a menu item (e.g. the combo it advertises) so customers can add it to the cart from the poster.
alter table public.restaurant_posters
  add column if not exists menu_item_id uuid references public.menu_items(id) on delete set null;
