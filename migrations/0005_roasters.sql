CREATE TABLE IF NOT EXISTS machine_controls (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  min_value REAL,
  max_value REAL,
  step REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS machine_batch_sizes (
  machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  grams INTEGER NOT NULL,
  charge_c REAL,
  rows_json TEXT,
  PRIMARY KEY (machine_id, grams)
);

ALTER TABLE machines ADD COLUMN roaster_seeded INTEGER NOT NULL DEFAULT 0;
