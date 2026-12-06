-- C&S Laundry (Tariq El Jdideh, opposite the Arab University): its price list as a shop on the app.
-- Prices per piece. Over 15 pieces: discount (the laundry confirms). Priced on sight (not listed):
-- layered skirts, layered dresses with stras, evening dresses — customers write them in the note.
-- Hidden (is_active = false) until the laundry pickup flow is decided — see the chat.
insert into public.restaurants (slug, kind, name, name_ar, tagline, address, lat, lng, is_active, sort)
values ('cs-laundry', 'shop', 'C&S Laundry', 'C&S للتنظيف والغسيل',
        'غسيل وكوي · خصم فوق الـ ١٥ قطعة · الفساتين والتنانير الطبقات حسب القطعة',
        'طريق الجديدة، مقابل الجامعة العربية', 33.871994, 35.497508, false, 50)
on conflict (slug) do nothing;

delete from public.menu_items where restaurant_id = (select id from public.restaurants where slug = 'cs-laundry');
insert into public.menu_items (restaurant_id, name, name_en, category, category_en, price_lbp, sort)
select r.id, v.name, v.name_en, v.category, v.category_en, v.price, v.sort
  from public.restaurants r, (values
  ('قميص – غسيل (١ لـ ٥ قطع)', 'Shirt – wash (1–5 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 150000, 1),
  ('قميص – كوي (١ لـ ٥ قطع)', 'Shirt – iron (1–5 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 200000, 2),
  ('قميص – غسيل (٦ لـ ١٠ قطع)', 'Shirt – wash (6–10 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 125000, 3),
  ('قميص – كوي (٦ لـ ١٠ قطع)', 'Shirt – iron (6–10 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 150000, 4),
  ('بلوزة – غسيل (١ لـ ٥ قطع)', 'Blouse – wash (1–5 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 150000, 5),
  ('بلوزة – كوي (١ لـ ٥ قطع)', 'Blouse – iron (1–5 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 200000, 6),
  ('بلوزة – غسيل (٦ لـ ١٠ قطع)', 'Blouse – wash (6–10 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 125000, 7),
  ('بلوزة – كوي (٦ لـ ١٠ قطع)', 'Blouse – iron (6–10 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 150000, 8),
  ('بنطلون – غسيل (١ لـ ٥ قطع)', 'Trousers – wash (1–5 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 150000, 9),
  ('بنطلون – كوي (١ لـ ٥ قطع)', 'Trousers – iron (1–5 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 200000, 10),
  ('بنطلون – غسيل (٦ لـ ١٠ قطع)', 'Trousers – wash (6–10 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 125000, 11),
  ('بنطلون – كوي (٦ لـ ١٠ قطع)', 'Trousers – iron (6–10 pieces)', 'قمصان وبلوزات وبناطيل', 'Shirts, blouses & trousers', 150000, 12),
  ('بدلة كاملة (٤ قطع) – غسيل وكوي', 'Full suit (4 pieces) – wash & iron', 'بدلات وجاكيتات', 'Suits & jackets', 1400000, 13),
  ('بدلة كاملة – غسيل', 'Full suit – wash', 'بدلات وجاكيتات', 'Suits & jackets', 950000, 14),
  ('بدلة كاملة – كوي', 'Full suit – iron', 'بدلات وجاكيتات', 'Suits & jackets', 950000, 15),
  ('جاكيت بدلة – غسيل وكوي', 'Suit jacket – wash & iron', 'بدلات وجاكيتات', 'Suits & jackets', 600000, 16),
  ('جاكيت بدلة – كوي', 'Suit jacket – iron', 'بدلات وجاكيتات', 'Suits & jackets', 400000, 17),
  ('جاكيت بدلة – غسيل', 'Suit jacket – wash', 'بدلات وجاكيتات', 'Suits & jackets', 300000, 18),
  ('جاكيت جوخ – غسيل', 'Wool coat – wash', 'بدلات وجاكيتات', 'Suits & jackets', 600000, 19),
  ('جاكيت جوخ – كوي', 'Wool coat – iron', 'بدلات وجاكيتات', 'Suits & jackets', 600000, 20),
  ('جاكيت نفخ – غسيل', 'Puffer jacket – wash', 'بدلات وجاكيتات', 'Suits & jackets', 350000, 21),
  ('لاب كوت', 'Lab coat', 'بدلات وجاكيتات', 'Suits & jackets', 900000, 22),
  ('تنورة – غسيل', 'Skirt – wash', 'تنانير وفساتين', 'Skirts & dresses', 300000, 23),
  ('تنورة – كوي', 'Skirt – iron', 'تنانير وفساتين', 'Skirts & dresses', 400000, 24),
  ('فستان طويل – غسيل', 'Long dress – wash', 'تنانير وفساتين', 'Skirts & dresses', 600000, 25),
  ('فستان طويل – كوي', 'Long dress – iron', 'تنانير وفساتين', 'Skirts & dresses', 700000, 26),
  ('هودي – غسيل', 'Hoodie – wash', 'هودي', 'Hoodies', 200000, 27),
  ('هودي – كوي', 'Hoodie – iron', 'هودي', 'Hoodies', 250000, 28),
  ('هودي – غسيل وكوي', 'Hoodie – wash & iron', 'هودي', 'Hoodies', 500000, 29),
  ('تياب داخلية (كل ٣ قطع)', 'Underwear (per 3 pieces)', 'تياب داخلية', 'Underwear', 100000, 30),
  ('حرام مفرد', 'Single blanket', 'حرامات ولحف', 'Blankets & duvets', 450000, 31),
  ('حرام مفرد ونص', 'One-and-a-half blanket', 'حرامات ولحف', 'Blankets & duvets', 600000, 32),
  ('حرام مجوز', 'Double blanket', 'حرامات ولحف', 'Blankets & duvets', 900000, 33),
  ('حرام مجوز طبقتين', 'Double blanket, 2 layers', 'حرامات ولحف', 'Blankets & duvets', 1200000, 34),
  ('لحاف مفرد', 'Single duvet', 'حرامات ولحف', 'Blankets & duvets', 500000, 35),
  ('لحاف مفرد ونص', 'One-and-a-half duvet', 'حرامات ولحف', 'Blankets & duvets', 700000, 36),
  ('لحاف مجوز', 'Double duvet', 'حرامات ولحف', 'Blankets & duvets', 1200000, 37),
  ('تنظيف شوز', 'Shoe cleaning', 'تنظيف أحذية', 'Shoe cleaning', 300000, 38),
  ('تنظيف بوط طويل', 'Long boot cleaning', 'تنظيف أحذية', 'Shoe cleaning', 450000, 39),
  ('تنظيف وتنشيف شوز – تسليم بنفس اليوم', 'Shoe clean & dry – same-day', 'تنظيف أحذية', 'Shoe cleaning', 450000, 40),
  ('تنظيف بوط طويل – تسليم بنفس اليوم (خلال ٥ ساعات)', 'Long boot cleaning – same-day (within 5 hours)', 'تنظيف أحذية', 'Shoe cleaning', 600000, 41)
  ) as v(name, name_en, category, category_en, price, sort)
 where r.slug = 'cs-laundry';
