-- Cupping a roast again on a later day keeps the earlier cupping here instead of overwriting it.
CREATE TABLE IF NOT EXISTS cupping_history (
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  replaced_at TEXT NOT NULL,
  cupping_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cupping_history_by_roast ON cupping_history(roast_id);
