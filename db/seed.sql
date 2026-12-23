-- Seed default facilities (only when table is empty)
INSERT INTO facilities (name, sport, area, price, icon, type)
SELECT v.name, v.sport, v.area, v.price, v.icon, v.type
FROM (VALUES
  ('Greenfield Football Arena', 'Football',   'Kondhwa, Pune',  600, '⚽', 'football'),
  ('Boundary Box Cricket',      'Cricket',    'NIBM, Pune',     800, '🏏', 'cricket'),
  ('Rally Pickleball Club',     'Pickleball', 'Baner, Pune',    500, '🏓', 'pickle'),
  ('Ace Badminton Courts',      'Badminton',  'Kothrud, Pune',  400, '🏸', 'badminton'),
  ('KickOff Sports Hub',        'Football',   'Hadapsar, Pune', 700, '⚽', 'football'),
  ('The Cricket Yard',          'Cricket',    'Kharadi, Pune',  750, '🏏', 'cricket')
) AS v(name, sport, area, price, icon, type)
WHERE NOT EXISTS (SELECT 1 FROM facilities);

-- Seed default venue settings
INSERT INTO settings (id, name, location, phone, open_time, close_time)
VALUES (1, 'PlaySlot Demo Arena', 'Pune, Maharashtra', '020 4000 1234', '06:00', '23:00')
ON CONFLICT (id) DO NOTHING;
