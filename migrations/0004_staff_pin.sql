-- Wrong staff PIN guesses; locked for an hour after 5.
ALTER TABLE users ADD COLUMN pin_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN pin_locked_until INTEGER NOT NULL DEFAULT 0;
