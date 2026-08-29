CREATE TABLE roast_event_aggregate_revisions (
  roast_id TEXT PRIMARY KEY REFERENCES roasts(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision >= 0)
);
