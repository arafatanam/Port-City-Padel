-- Tournament types: the app makes the matches and moves people on (src/shared/tournament.ts).
ALTER TABLE tournaments ADD COLUMN type TEXT NOT NULL DEFAULT 'custom';
ALTER TABLE tournaments ADD COLUMN scoring TEXT NOT NULL DEFAULT '3sets';
ALTER TABLE tournaments ADD COLUMN games INTEGER;
ALTER TABLE tournaments ADD COLUMN groups INTEGER;
ALTER TABLE tournaments ADD COLUMN third INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tournaments ADD COLUMN started_at INTEGER;
ALTER TABLE tournament_entries ADD COLUMN sex TEXT CHECK (sex IN ('m', 'w'));
ALTER TABLE tournament_entries ADD COLUMN seed INTEGER;

-- A side is one entry, or two when partners change every match. Empty until it's known who plays.
CREATE TABLE cup_matches (
  id INTEGER PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
  key TEXT NOT NULL,
  pos INTEGER NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  round INTEGER NOT NULL DEFAULT 0,
  grp INTEGER,
  a1 INTEGER REFERENCES tournament_entries(id),
  a2 INTEGER REFERENCES tournament_entries(id),
  b1 INTEGER REFERENCES tournament_entries(id),
  b2 INTEGER REFERENCES tournament_entries(id),
  score TEXT NOT NULL DEFAULT '',
  winner TEXT CHECK (winner IN ('a', 'b', 'd')),
  UNIQUE (tournament_id, key)
);
INSERT INTO cup_matches (tournament_id, key, pos, label, a1, b1, score, winner)
  SELECT tournament_id, 'c' || id, id, round, a_entry, b_entry, score, CASE winner WHEN a_entry THEN 'a' WHEN b_entry THEN 'b' END FROM tournament_matches;
DROP TABLE tournament_matches;
ALTER TABLE cup_matches RENAME TO tournament_matches;
