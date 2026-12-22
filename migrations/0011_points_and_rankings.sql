-- The Club Admin decides the points: how a match is played, table points per result, and ranking points per place.
ALTER TABLE tournaments ADD COLUMN table_mode TEXT NOT NULL DEFAULT 'wins';
ALTER TABLE tournaments ADD COLUMN win_pts INTEGER NOT NULL DEFAULT 3;
ALTER TABLE tournaments ADD COLUMN draw_pts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tournaments ADD COLUMN loss_pts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournaments ADD COLUMN rank_pts TEXT NOT NULL DEFAULT '[100,60,40,20,10]';
UPDATE tournaments SET scoring = CASE scoring WHEN '1set' THEN 's1g6' WHEN '3sets' THEN 's3g6' ELSE scoring END;
UPDATE tournaments SET table_mode = 'score' WHERE type IN ('americano', 'mixed', 'mexicano', 'box');
-- Mexicano and Beat the Box are gone; King & Queen is now King of the Court with mixed pairs.
UPDATE tournaments SET type = 'custom' WHERE type IN ('mexicano', 'box') OR (type = 'kingqueen' AND format = 'singles');
-- Ranking points typed in by the Club Admin (e.g. from the club's other software) = tournament points + this.
ALTER TABLE users ADD COLUMN rank_adjust INTEGER NOT NULL DEFAULT 0;
