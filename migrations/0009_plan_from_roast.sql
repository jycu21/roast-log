-- A plan can start from an earlier roast of the same lot (source_kind ROAST,
-- with source_roast_id naming it). SQLite cannot change a CHECK in place, so
-- the table is rebuilt. Nothing references roast_plans.

CREATE TABLE roast_plans_next (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL REFERENCES green_lots(id) ON DELETE CASCADE,
  roaster_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  grams INTEGER NOT NULL,
  planned_for TEXT,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('PROFILE', 'ROAST', 'DEFAULT', 'BLANK')),
  source_roast_id TEXT,
  source_rows_json TEXT NOT NULL,
  charge_c REAL,
  rows_json TEXT NOT NULL,
  roast_id TEXT REFERENCES roasts(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO roast_plans_next (id, lot_id, roaster_id, grams, planned_for, source_kind, source_roast_id,
  source_rows_json, charge_c, rows_json, roast_id, updated_at)
SELECT id, lot_id, roaster_id, grams, planned_for, source_kind, source_roast_id,
  source_rows_json, charge_c, rows_json, roast_id, updated_at
FROM roast_plans;
DROP TABLE roast_plans;
ALTER TABLE roast_plans_next RENAME TO roast_plans;
CREATE INDEX roast_plans_by_lot ON roast_plans(lot_id, updated_at);
CREATE TRIGGER roast_plans_locked_once_recorded
  BEFORE UPDATE ON roast_plans
  WHEN OLD.roast_id IS NOT NULL AND NEW.roast_id IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'a recorded plan is locked'); END;
