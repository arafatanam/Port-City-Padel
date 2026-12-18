-- Players: in = playing; left = dropped out in time (pays nothing); late = dropped out after the cutoff
-- (still owes their share until someone takes their spot, then becomes left).
ALTER TABLE booking_players ADD COLUMN status TEXT NOT NULL DEFAULT 'in' CHECK (status IN ('in', 'left', 'late'));
ALTER TABLE booking_players ADD COLUMN joined_via_spot INTEGER;

-- kind: game = player booking, block = court blocked by staff (maintenance, event, tournament)
ALTER TABLE bookings ADD COLUMN kind TEXT NOT NULL DEFAULT 'game' CHECK (kind IN ('game', 'block'));
ALTER TABLE bookings ADD COLUMN label TEXT;
ALTER TABLE bookings ADD COLUMN reminder_sent INTEGER NOT NULL DEFAULT 0;

ALTER TABLE users ADD COLUMN late_drops INTEGER NOT NULL DEFAULT 0;

CREATE TABLE open_spots (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  min_level INTEGER NOT NULL CHECK (min_level BETWEEN 1 AND 4),
  -- open: looking; filled: someone joined; closed: 30 min before start, or host removed it
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'closed')),
  replaces_player_id INTEGER REFERENCES booking_players(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX spots_booking ON open_spots (booking_id, status);

CREATE TABLE promo_codes (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value INTEGER NOT NULL CHECK (value > 0),
  expires_on TEXT,           -- last play date it can be used for booking, YYYY-MM-DD
  max_uses INTEGER,          -- NULL = unlimited
  per_player INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE promo_uses (
  code TEXT NOT NULL REFERENCES promo_codes(code),
  user_id INTEGER NOT NULL REFERENCES users(id),
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  PRIMARY KEY (booking_id)
);
CREATE INDEX promo_uses_user ON promo_uses (code, user_id);

CREATE TABLE waitlist (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  play_date TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  notified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, play_date, start_min, duration_min)
);
CREATE INDEX waitlist_date ON waitlist (play_date, notified);

CREATE TABLE tournaments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  play_date TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('pairs', 'singles')),
  min_level INTEGER NOT NULL DEFAULT 1,
  max_level INTEGER NOT NULL DEFAULT 4,
  entry_fee INTEGER NOT NULL DEFAULT 0,
  max_entries INTEGER NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'finished', 'cancelled')),
  block_booking_id INTEGER REFERENCES bookings(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE tournament_entries (
  id INTEGER PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  partner_id INTEGER REFERENCES users(id),
  partner_name TEXT,
  paid INTEGER NOT NULL DEFAULT 0,
  place INTEGER,             -- 1 = winner, 2 = runner-up, …
  points INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (tournament_id, user_id)
);
CREATE INDEX entries_partner ON tournament_entries (partner_id);
