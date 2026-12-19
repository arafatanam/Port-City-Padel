-- Logins made with the test code stop working when real player login opens.
ALTER TABLE sessions ADD COLUMN test INTEGER NOT NULL DEFAULT 0;
-- One profile per staff role from now on: keep the newest, retire the rest and log them out.
UPDATE users SET role = 'player' WHERE email LIKE '%@staff.invalid'
  AND id NOT IN (SELECT MAX(id) FROM users WHERE email LIKE '%@staff.invalid' GROUP BY role);
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'player' AND email LIKE '%@staff.invalid');
DELETE FROM push_subscriptions WHERE user_id IN (SELECT id FROM users WHERE role = 'player' AND email LIKE '%@staff.invalid');
