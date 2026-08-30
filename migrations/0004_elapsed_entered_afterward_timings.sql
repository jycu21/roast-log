-- An operator knows "first crack came 9:05 after charge". They do not know, and
-- have no reason to know, that they charged at 14:37:22. The old shape
-- constraint admitted a null occurred_at only for LEGACY_UNVERIFIED, so a true
-- elapsed observation could not be stored at all -- and the only way to satisfy
-- the constraint would have been to invent a wall-clock CHARGE nobody observed.
--
-- This adds a third legitimate shape: ENTERED_AFTERWARD with a stated offset and
-- no wall-clock time. It widens what may be stored and promotes nothing: every
-- existing row already satisfies one of the two original branches, so no row is
-- rewritten and no evidence changes classification.
--
-- SQLite cannot alter a CHECK in place, so the table is rebuilt. Column names,
-- types, order, primary key, foreign key and both indexes are unchanged, and
-- the copy names every column on both sides rather than trusting position.
--
-- No PRAGMA here on purpose: nothing references roast_events, so foreign key
-- state cannot affect this rebuild, and one fewer parser-sensitive construct is
-- one fewer way to repeat 0003.

CREATE TABLE roast_events_new (
  id TEXT PRIMARY KEY,
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  milestone TEXT NOT NULL CHECK (milestone IN (
    'CHARGE', 'DRY_END', 'FIRST_ISOLATED_CRACK', 'FIRST_CRACK_START', 'DROP', 'ABORT'
  )),
  at_seconds INTEGER,
  occurred_at TEXT,
  recorded_at TEXT NOT NULL,
  capture_source TEXT NOT NULL CHECK (capture_source IN (
    'CAPTURED_LIVE', 'ENTERED_AFTERWARD', 'IMPORTED_ARTIFACT', 'LEGACY_UNVERIFIED'
  )),
  initial_capture_source TEXT NOT NULL CHECK (initial_capture_source IN (
    'CAPTURED_LIVE', 'ENTERED_AFTERWARD', 'IMPORTED_ARTIFACT', 'LEGACY_UNVERIFIED'
  )),
  corrected_at TEXT,
  retracted_at TEXT,
  observations_json TEXT NOT NULL,
  abort_reason TEXT,
  note TEXT,
  CONSTRAINT roast_events_offset_shape CHECK (
    (capture_source = 'LEGACY_UNVERIFIED'
      AND initial_capture_source = 'LEGACY_UNVERIFIED'
      AND occurred_at IS NULL AND at_seconds IS NOT NULL AND at_seconds >= 0
      AND milestone IN ('FIRST_CRACK_START', 'DROP')
      AND corrected_at IS NULL)
    OR
    (capture_source = 'ENTERED_AFTERWARD'
      AND initial_capture_source = 'ENTERED_AFTERWARD'
      AND occurred_at IS NULL AND at_seconds IS NOT NULL AND at_seconds >= 0
      AND milestone IN ('DRY_END', 'FIRST_ISOLATED_CRACK', 'FIRST_CRACK_START', 'DROP'))
    OR
    (capture_source != 'LEGACY_UNVERIFIED'
      AND initial_capture_source != 'LEGACY_UNVERIFIED' AND occurred_at IS NOT NULL)
  )
);

INSERT INTO roast_events_new (
  id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
  capture_source, initial_capture_source, corrected_at, retracted_at,
  observations_json, abort_reason, note
)
SELECT id, roast_id, milestone, at_seconds, occurred_at, recorded_at,
       capture_source, initial_capture_source, corrected_at, retracted_at,
       observations_json, abort_reason, note
  FROM roast_events;

DROP TABLE roast_events;
ALTER TABLE roast_events_new RENAME TO roast_events;

CREATE UNIQUE INDEX roast_events_one_live_observation
  ON roast_events(roast_id, milestone)
  WHERE initial_capture_source = 'CAPTURED_LIVE';
CREATE INDEX roast_events_by_roast_occurred
  ON roast_events(roast_id, at_seconds, occurred_at, id);
