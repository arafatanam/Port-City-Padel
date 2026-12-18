CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 4),
  role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'club_admin', 'court_manager')),
  credit INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE login_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO settings (key, value) VALUES
  ('hourly_rate', '3000'),
  ('racket_price', '250'),
  ('ball_price', '0'),
  ('bkash_number', '');

CREATE TABLE bookings (
  id INTEGER PRIMARY KEY,
  host_id INTEGER NOT NULL REFERENCES users(id),
  play_date TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  -- held: waiting for the Court Manager to check the deposit; confirmed; cancelled; expired (hold ran out or rejected)
  status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'cancelled', 'expired')),
  court_price INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  promo_code TEXT,
  deposit INTEGER NOT NULL,
  credit_used INTEGER NOT NULL DEFAULT 0,
  deposit_trx TEXT,
  held_until INTEGER,
  created_at INTEGER NOT NULL,
  cancelled_at INTEGER
);
CREATE INDEX bookings_date ON bookings (play_date, status);
CREATE INDEX bookings_host ON bookings (host_id);

CREATE TABLE booking_players (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  user_id INTEGER REFERENCES users(id),
  guest_name TEXT,
  level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 4),
  is_host INTEGER NOT NULL DEFAULT 0,
  pay_method TEXT CHECK (pay_method IN ('bkash', 'cash')),
  paid INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX players_booking ON booking_players (booking_id);
CREATE INDEX players_user ON booking_players (user_id);

CREATE TABLE extras (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  label TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  payer_ids TEXT NOT NULL DEFAULT '[]' -- JSON array of booking_players.id; empty = split by everyone
);
CREATE INDEX extras_booking ON extras (booking_id);
