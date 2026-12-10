-- Plans, recorded roasts and saved lot profiles for the poster screens.
-- A plan stays editable until its roast is recorded; from then on it is locked.

CREATE TABLE roast_plans (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL REFERENCES green_lots(id) ON DELETE CASCADE,
  roaster_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  grams INTEGER NOT NULL,
  planned_for TEXT,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('PROFILE', 'DEFAULT', 'BLANK')),
  source_roast_id TEXT,
  source_rows_json TEXT NOT NULL,
  charge_c REAL,
  rows_json TEXT NOT NULL,
  roast_id TEXT REFERENCES roasts(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX roast_plans_by_lot ON roast_plans(lot_id, updated_at);
CREATE TRIGGER roast_plans_locked_once_recorded
  BEFORE UPDATE ON roast_plans
  WHEN OLD.roast_id IS NOT NULL AND NEW.roast_id IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'a recorded plan is locked'); END;

CREATE TABLE lot_profiles (
  lot_id TEXT NOT NULL REFERENCES green_lots(id) ON DELETE CASCADE,
  roaster_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  grams INTEGER NOT NULL,
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  PRIMARY KEY (lot_id, roaster_id, grams)
);

ALTER TABLE roast_core ADD COLUMN plan_id TEXT;
ALTER TABLE roast_core ADD COLUMN sheet_source_kind TEXT;
ALTER TABLE roast_core ADD COLUMN sheet_source_rows_json TEXT;
ALTER TABLE roast_core ADD COLUMN as_roasted_rows_json TEXT;
ALTER TABLE roast_core ADD COLUMN next_roast TEXT;
