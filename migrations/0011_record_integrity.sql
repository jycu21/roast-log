ALTER TABLE roast_plans ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE roast_core ADD COLUMN record_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE roast_core ADD COLUMN execution_json TEXT;

CREATE TABLE IF NOT EXISTS roast_record_history (
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  recorded_at TEXT NOT NULL,
  previous_json TEXT NOT NULL,
  PRIMARY KEY (roast_id, revision)
);

CREATE TABLE IF NOT EXISTS roast_save_requests (
  request_id TEXT PRIMARY KEY,
  roast_id TEXT REFERENCES roasts(id) ON DELETE SET NULL,
  input_json TEXT NOT NULL,
  valid INTEGER NOT NULL CONSTRAINT roast_save_current CHECK (valid = 1)
);
