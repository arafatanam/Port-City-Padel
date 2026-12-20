-- The Court Manager's slot: call the host, play, finish (bill goes out), payment done.
ALTER TABLE bookings ADD COLUMN call_sent INTEGER NOT NULL DEFAULT 0; -- manager reminded to call
ALTER TABLE bookings ADD COLUMN coming INTEGER NOT NULL DEFAULT 0;    -- host said yes on the phone
ALTER TABLE bookings ADD COLUMN finished_at INTEGER;
ALTER TABLE booking_players ADD COLUMN guest_email TEXT;
CREATE INDEX players_guest_email ON booking_players (guest_email) WHERE guest_email IS NOT NULL;

-- A tournament can run over several days at the same hours; each day blocks the court.
-- tournaments.play_date stays the first day. tournaments.block_booking_id is no longer used.
CREATE TABLE tournament_days (
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  play_date TEXT NOT NULL,
  block_booking_id INTEGER NOT NULL REFERENCES bookings(id),
  PRIMARY KEY (tournament_id, play_date)
);
INSERT INTO tournament_days SELECT id, play_date, block_booking_id FROM tournaments WHERE block_booking_id IS NOT NULL;

CREATE TABLE tournament_matches (
  id INTEGER PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  round TEXT NOT NULL DEFAULT '',
  a_entry INTEGER NOT NULL REFERENCES tournament_entries(id),
  b_entry INTEGER NOT NULL REFERENCES tournament_entries(id),
  score TEXT NOT NULL DEFAULT '',
  winner INTEGER REFERENCES tournament_entries(id)
);
CREATE INDEX matches_tournament ON tournament_matches (tournament_id);
