ALTER TABLE roast_core ADD COLUMN skip_cupping INTEGER NOT NULL DEFAULT 0 CHECK (skip_cupping IN (0, 1));
