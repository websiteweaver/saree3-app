-- ============================================================================
-- SAREE3 · zones seed (approximate centres — tune radius/centres in the dashboard)
-- BEIRUT         → flat 300,000 LBP
-- GREATER_BEIRUT → flat 450,000 LBP
-- OUTSIDE        → base + per-km (see pricing_rules)
-- ============================================================================
insert into public.zones (id, name_en, name_ar, region, center_lat, center_lng, radius_km) values
  -- Beirut (administrative city)
  ('hamra',            'Hamra',              'الحمرا',            'BEIRUT', 33.8959, 35.4823, 0.70),
  ('ras-beirut',       'Ras Beirut',         'رأس بيروت',         'BEIRUT', 33.9000, 35.4780, 0.60),
  ('manara',           'Manara',             'المنارة',           'BEIRUT', 33.9005, 35.4690, 0.60),
  ('raouche',          'Raouche',            'الروشة',            'BEIRUT', 33.8890, 35.4700, 0.70),
  ('ain-el-mreisseh',  'Ain El Mreisseh',    'عين المريسة',       'BEIRUT', 33.9010, 35.4880, 0.50),
  ('verdun',           'Verdun',             'فردان',             'BEIRUT', 33.8860, 35.4830, 0.70),
  ('downtown',         'Downtown',           'وسط البلد',         'BEIRUT', 33.8960, 35.5040, 0.80),
  ('gemmayzeh',        'Gemmayzeh',          'الجميزة',           'BEIRUT', 33.8950, 35.5160, 0.50),
  ('mar-mikhael',      'Mar Mikhael',        'مار مخايل',         'BEIRUT', 33.8970, 35.5230, 0.50),
  ('achrafieh',        'Achrafieh',          'الأشرفية',          'BEIRUT', 33.8880, 35.5200, 1.00),
  ('sodeco',           'Sodeco',             'السوديكو',          'BEIRUT', 33.8820, 35.5100, 0.50),
  ('badaro',           'Badaro',             'بدارو',             'BEIRUT', 33.8700, 35.5110, 0.60),
  ('mazraa',           'Mazraa',             'المزرعة',           'BEIRUT', 33.8780, 35.4950, 0.80),
  ('basta',            'Basta',              'البسطة',            'BEIRUT', 33.8850, 35.5000, 0.50),
  ('tariq-el-jdideh',  'Tariq El Jdideh',    'طريق الجديدة',      'BEIRUT', 33.8680, 35.4930, 0.90),
  ('karantina',        'Karantina',          'الكرنتينا',         'BEIRUT', 33.9030, 35.5310, 0.60),

  -- Greater Beirut
  ('bourj-hammoud',    'Bourj Hammoud',      'برج حمود',          'GREATER_BEIRUT', 33.8920, 35.5400, 1.00),
  ('sin-el-fil',       'Sin El Fil',         'سن الفيل',          'GREATER_BEIRUT', 33.8750, 35.5350, 1.00),
  ('dekwaneh',         'Dekwaneh',           'الدكوانة',          'GREATER_BEIRUT', 33.8800, 35.5500, 1.00),
  ('jdeideh',          'Jdeideh',            'الجديدة',           'GREATER_BEIRUT', 33.8930, 35.5600, 1.20),
  ('antelias',         'Antelias',           'أنطلياس',           'GREATER_BEIRUT', 33.9150, 35.5950, 1.20),
  ('dbayeh',           'Dbayeh',             'ضبية',              'GREATER_BEIRUT', 33.9400, 35.5950, 1.20),
  ('furn-el-chebbak',  'Furn El Chebbak',    'فرن الشباك',        'GREATER_BEIRUT', 33.8650, 35.5250, 0.80),
  ('hazmieh',          'Hazmieh',            'الحازمية',          'GREATER_BEIRUT', 33.8550, 35.5400, 1.00),
  ('baabda',           'Baabda',             'بعبدا',             'GREATER_BEIRUT', 33.8330, 35.5440, 1.20),
  ('hadath',           'Hadath',             'الحدث',             'GREATER_BEIRUT', 33.8350, 35.5200, 1.00),
  ('haret-hreik',      'Haret Hreik (Dahieh)','حارة حريك (الضاحية)','GREATER_BEIRUT', 33.8520, 35.5050, 1.20),
  ('ghobeiry',         'Ghobeiry / Chiyah',  'الغبيري / الشياح',  'GREATER_BEIRUT', 33.8600, 35.4990, 1.00),
  ('jnah',             'Jnah',               'الجناح',            'GREATER_BEIRUT', 33.8600, 35.4850, 0.90),
  ('airport',          'Airport (BEY)',      'المطار',            'GREATER_BEIRUT', 33.8210, 35.4880, 1.50),
  ('choueifat',        'Choueifat',          'الشويفات',          'GREATER_BEIRUT', 33.8030, 35.5100, 2.00),
  ('khaldeh',          'Khaldeh',            'خلدة',              'GREATER_BEIRUT', 33.7900, 35.4800, 1.50),

  -- Outside Greater Beirut
  ('jounieh',          'Jounieh',            'جونية',             'OUTSIDE', 33.9810, 35.6180, 2.50),
  ('broummana',        'Broummana',          'برمانا',            'OUTSIDE', 33.8830, 35.6200, 2.00),
  ('jbeil',            'Jbeil (Byblos)',     'جبيل',              'OUTSIDE', 34.1210, 35.6480, 2.50),
  ('batroun',          'Batroun',            'البترون',           'OUTSIDE', 34.2550, 35.6580, 2.00),
  ('tripoli',          'Tripoli',            'طرابلس',            'OUTSIDE', 34.4367, 35.8497, 4.00),
  ('aley',             'Aley',               'عاليه',             'OUTSIDE', 33.8100, 35.6000, 2.00),
  ('bhamdoun',         'Bhamdoun',           'بحمدون',            'OUTSIDE', 33.8000, 35.6600, 2.00),
  ('damour',           'Damour',             'الدامور',           'OUTSIDE', 33.7300, 35.4500, 2.00),
  ('saida',            'Saida (Sidon)',      'صيدا',              'OUTSIDE', 33.5570, 35.3720, 3.00),
  ('nabatieh',         'Nabatieh',           'النبطية',           'OUTSIDE', 33.3780, 35.4840, 3.00),
  ('tyre',             'Tyre (Sour)',        'صور',               'OUTSIDE', 33.2700, 35.2030, 3.00),
  ('chtaura',          'Chtaura',            'شتورة',             'OUTSIDE', 33.8150, 35.8500, 2.00),
  ('zahle',            'Zahle',              'زحلة',              'OUTSIDE', 33.8460, 35.9020, 3.00),
  ('baalbek',          'Baalbek',            'بعلبك',             'OUTSIDE', 34.0050, 36.2110, 3.00)
on conflict (id) do nothing;
