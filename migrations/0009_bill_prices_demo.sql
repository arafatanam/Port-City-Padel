-- The Court Manager's own discount on a bill. `discount` is the total off (promo + this); club_discount is this part.
ALTER TABLE bookings ADD COLUMN off_kind TEXT CHECK (off_kind IN ('percent', 'fixed'));
ALTER TABLE bookings ADD COLUMN off_value INTEGER;
ALTER TABLE bookings ADD COLUMN club_discount INTEGER NOT NULL DEFAULT 0;

-- Court price is set as an amount for any length of time; hourly_rate is worked out from it.
INSERT INTO settings (key, value) SELECT 'court_price', value FROM settings WHERE key = 'hourly_rate';
INSERT INTO settings (key, value) VALUES ('court_minutes', '60');
DELETE FROM settings WHERE key IN ('tutorial_ios', 'tutorial_android');

-- Demo data for trying the app out (worker/demo.ts).
ALTER TABLE bookings ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournaments ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promo_codes ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
