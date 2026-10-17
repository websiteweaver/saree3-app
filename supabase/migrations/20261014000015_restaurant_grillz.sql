-- ============================================================================
-- SAREE3 · second restaurant: GRILLZ — Burger. Done Right.
-- No phone number is stored. Hidden (is_active = false) until an admin sets
-- its location in the app (Admin → Restaurants & menus → Grillz).
-- Prices are the menu's "L.L" figures in thousands (650 L.L = 650,000 LBP).
-- ============================================================================
insert into public.restaurants (slug, name, name_ar, tagline, logo_path, is_active, sort)
values ('grillz', 'Grillz', 'غريلز', 'Burger. Done Right.', null, false, 2)
on conflict (slug) do nothing;

do $$
declare r uuid;
begin
  select id into r from public.restaurants where slug = 'grillz';
  if exists (select 1 from public.menu_items where restaurant_id = r) then
    return;  -- already added; edit prices from the admin screen
  end if;

  insert into public.menu_items (restaurant_id, category, category_en, name, name_en, description, price_lbp, sort) values
  -- Beef burgers (100% Angus beef)
  (r, 'برغر لحمة', 'Beef Burgers', 'غريلز باربكيو', 'Grillz BBQ', 'BBQ mayo · BBQ sauce · lettuce · tomato · pickles · 130g Angus beef · grilled onion · chips', 650000, 101),
  (r, 'برغر لحمة', 'Beef Burgers', 'غريلز تشيز', 'Grillz Cheese', 'Cocktail sauce · lettuce · tomato · pickles · 130g Angus beef · cheddar · grilled onion', 600000, 102),
  (r, 'برغر لحمة', 'Beef Burgers', 'غريلز مشروم', 'Grillz Mushroom', 'Mushroom sauce · lettuce · 130g Angus beef · grilled mushroom & onion · Swiss cheese', 650000, 103),
  (r, 'برغر لحمة', 'Beef Burgers', 'ترافل مشروم', 'Truffle Mushroom', 'Truffle mayo · lettuce · 130g Angus beef · mushroom · Swiss cheese', 650000, 104),
  (r, 'برغر لحمة', 'Beef Burgers', 'غريلز سموكد إن', 'Grillz Smoked In', 'BBQ mayo · lettuce · tomato · 130g Angus beef · julienne beef steak · halal beef bacon · Grillz crispy BBQ · Emmental cheese', 790000, 105),
  -- Chicken burgers
  (r, 'برغر دجاج', 'Chicken Burgers', 'هيلفاير تشكن', 'Hellfire Chicken', 'Hellfire sauce · lettuce · jalapeños · fried chicken · cheddar · chips', 550000, 201),
  (r, 'برغر دجاج', 'Chicken Burgers', 'غولدن بايت', 'Golden Bite', 'Honey mustard sauce · lettuce · tomato · pickles · fried chicken · mozzarella patty · Grillz crispy', 600000, 202),
  -- Specials
  (r, 'سبيشال', 'Specials', 'بلايز تشكن برغر', 'Blaze Chicken Burger', 'Honey mustard sauce · lettuce · dill pickles · chips · grilled chicken · cheddar', 490000, 301),
  (r, 'سبيشال', 'Specials', 'ليبانيز برغر', 'Lebanese Burger', 'Ketchup · fries · coleslaw · 100g Angus beef', 400000, 302),
  (r, 'سبيشال', 'Specials', 'كيدز برغر', 'Kids Burger', 'Ketchup · lettuce · tomato · pickles · 100g Angus beef', 380000, 303),
  -- Wraps & quesadilla
  (r, 'راب وكاساديا', 'Wraps & Quesadilla', 'بي بي كيو بونلس راب', 'BBQ Boneless Wrap', 'BBQ sauce · aioli mayo · mix cheese · lettuce · pickles · fried chicken strips · chips', 500000, 401),
  (r, 'راب وكاساديا', 'Wraps & Quesadilla', 'هاني مسترد راب', 'Honey Mustard Wrap', 'Honey mustard · BBQ sauce · mix cheese · lettuce · pickles · fried chicken strips · chips', 500000, 402),
  (r, 'راب وكاساديا', 'Wraps & Quesadilla', 'غريلز كاساديا', 'Grillz Quesadilla', 'Marinated chicken · mixed cheese · onion · red & green peppers · served with truffle mayo & sweet chili', 550000, 403),
  -- Appetizers
  (r, 'مقبلات', 'Appetizers', 'هيفي فرايز', 'Heavy Fries', 'Fries · cheddar · breaded fried chicken · BBQ & honey mustard · chips', 650000, 501),
  (r, 'مقبلات', 'Appetizers', 'تشكن ستريبس', 'Chicken Strips', '4 pcs · served with honey mustard dip', 500000, 502),
  (r, 'مقبلات', 'Appetizers', 'موزاريلا ستيكس', 'Mozzarella Sticks', '4 pcs', 400000, 503),
  (r, 'مقبلات', 'Appetizers', 'هالابينو سبايس شوتس', 'Jalapeño Spice Shots', '5 pcs', 400000, 504),
  (r, 'مقبلات', 'Appetizers', 'كلاسيك فرايز', 'Classic Fries', 'Served with ketchup', 300000, 505),
  (r, 'مقبلات', 'Appetizers', 'كيرلي فرايز', 'Curly Fries', 'Served with cheddar dip', 400000, 506),
  -- Add-ons
  (r, 'إضافات', 'Add-ons', 'كومبو بطاطا + بيبسي', 'Combo: fries + Pepsi', null, 300000, 601),
  (r, 'إضافات', 'Add-ons', 'جبنة إضافية', 'Extra cheese', null, 100000, 602),
  (r, 'إضافات', 'Add-ons', 'صوص إضافي', 'Extra sauce', null, 70000, 603),
  (r, 'إضافات', 'Add-ons', 'لحمة إضافية', 'Extra beef', null, 250000, 604),
  (r, 'إضافات', 'Add-ons', 'دجاج إضافي', 'Extra chicken', null, 180000, 605);
end $$;
