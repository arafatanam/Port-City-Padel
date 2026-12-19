-- Staff log in with a PIN and no email, so wrong guesses are counted per network and overall.
CREATE TABLE pin_guesses (who TEXT PRIMARY KEY, tries INTEGER NOT NULL, resets_at INTEGER NOT NULL);
-- Profile pictures: 256px JPEGs, small enough for the database. photo_at = 0 means none.
CREATE TABLE photos (user_id INTEGER PRIMARY KEY REFERENCES users(id), data BLOB NOT NULL);
ALTER TABLE users ADD COLUMN photo_at INTEGER NOT NULL DEFAULT 0;
