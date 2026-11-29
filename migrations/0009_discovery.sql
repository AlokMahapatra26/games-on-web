ALTER TABLE games ADD COLUMN category TEXT NOT NULL DEFAULT 'Arcade';
ALTER TABLE games ADD COLUMN plays INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_games_category ON games(category);
CREATE INDEX IF NOT EXISTS idx_games_plays ON games(plays DESC);

