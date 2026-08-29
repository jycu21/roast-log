PRAGMA foreign_keys = ON;

CREATE TABLE roasts (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('DRAFT', 'RESTING', 'READY', 'CUPPED', 'ABORTED'))
);

CREATE TABLE green_lots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  origin TEXT,
  process TEXT,
  process_slug TEXT,
  remaining_grams INTEGER NOT NULL CHECK (remaining_grams >= 0),
  density_grams_per_litre REAL,
  moisture_pct REAL,
  producer TEXT,
  variety TEXT,
  altitude TEXT,
  arrival_date TEXT
);

CREATE TABLE machines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  last_used_at TEXT
);

CREATE TABLE machine_batch_profiles (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL,
  nominal_batch_size_g INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  profile_json TEXT NOT NULL
);

CREATE TABLE profile_calibrations (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES machine_batch_profiles(id),
  from_revision INTEGER NOT NULL,
  to_revision INTEGER NOT NULL,
  approved_at TEXT NOT NULL,
  record_json TEXT NOT NULL
);

CREATE TABLE roast_core (
  roast_id TEXT PRIMARY KEY REFERENCES roasts(id) ON DELETE CASCADE,
  batch TEXT NOT NULL UNIQUE,
  roast_date TEXT NOT NULL,
  green_lot_id TEXT NOT NULL REFERENCES green_lots(id),
  roaster_id TEXT REFERENCES machines(id),
  machine_batch_profile_id TEXT,
  green_in_grams INTEGER,
  roasted_out_grams INTEGER,
  charge_temp_c REAL,
  turning_point_seconds INTEGER,
  turning_point_temp_c REAL,
  dry_end_seconds INTEGER,
  dry_end_temp_c REAL,
  first_crack_temp_c REAL,
  drop_temp_c REAL,
  curve_photo_url TEXT,
  notes TEXT,
  tasting_notes_json TEXT NOT NULL DEFAULT '[]',
  cupping_json TEXT,
  cupping_verdict TEXT NOT NULL DEFAULT 'NOT_YET_CUPPED',
  is_reference INTEGER NOT NULL DEFAULT 0 CHECK (is_reference IN (0, 1)),
  source_classification TEXT NOT NULL CHECK (source_classification IN (
    'REAL_ARTIFACT', 'MANUALLY_ATTESTED_REAL', 'DEMO_FIXTURE',
    'GENERATED_EXAMPLE', 'UNVERIFIED_HISTORICAL'
  )),
  plan_snapshot_json TEXT,
  accepted_change_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE empirical_roasts (
  roast_id TEXT PRIMARY KEY REFERENCES roasts(id) ON DELETE CASCADE,
  source_classification TEXT NOT NULL CHECK (source_classification IN (
    'REAL_ARTIFACT', 'MANUALLY_ATTESTED_REAL', 'DEMO_FIXTURE',
    'GENERATED_EXAMPLE', 'UNVERIFIED_HISTORICAL'
  )),
  execution TEXT CHECK (execution IS NULL OR execution IN ('CLEAN', 'STALLED')),
  corrections_json TEXT NOT NULL DEFAULT '[]',
  technical_json TEXT,
  descriptive_json TEXT,
  preference_json TEXT
);

CREATE TABLE roast_work_items (
  id TEXT PRIMARY KEY,
  roast_id TEXT NOT NULL UNIQUE REFERENCES roasts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ADD_DETAILS', 'WAIT', 'CUP_NOW')),
  status TEXT NOT NULL CHECK (status = 'PENDING')
);

CREATE TABLE roast_events (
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
  CONSTRAINT roast_events_legacy_offset_shape CHECK (
    (capture_source = 'LEGACY_UNVERIFIED'
      AND initial_capture_source = 'LEGACY_UNVERIFIED'
      AND occurred_at IS NULL AND at_seconds IS NOT NULL AND at_seconds >= 0
      AND milestone IN ('FIRST_CRACK_START', 'DROP') AND corrected_at IS NULL)
    OR
    (capture_source != 'LEGACY_UNVERIFIED'
      AND initial_capture_source != 'LEGACY_UNVERIFIED' AND occurred_at IS NOT NULL)
  )
);

CREATE TABLE experiments (
  id TEXT PRIMARY KEY,
  hypothesis TEXT NOT NULL,
  baseline_roast_id TEXT NOT NULL REFERENCES roasts(id),
  intended_change TEXT NOT NULL,
  roast_id TEXT REFERENCES roasts(id),
  status TEXT NOT NULL CHECK (status IN ('PENDING_CONCLUSION', 'CONCLUDED')),
  conclusion TEXT CHECK (conclusion IS NULL OR conclusion IN ('SUPPORTS', 'CONTRADICTS', 'INCONCLUSIVE')),
  conclusion_note TEXT,
  created_at TEXT NOT NULL,
  concluded_at TEXT,
  source_classification TEXT NOT NULL CHECK (source_classification IN (
    'REAL_ARTIFACT', 'MANUALLY_ATTESTED_REAL', 'DEMO_FIXTURE',
    'GENERATED_EXAMPLE', 'UNVERIFIED_HISTORICAL'
  )),
  CHECK (
    (status = 'PENDING_CONCLUSION' AND conclusion IS NULL AND concluded_at IS NULL)
    OR (status = 'CONCLUDED' AND conclusion IS NOT NULL AND concluded_at IS NOT NULL)
  )
);

CREATE TABLE deferred_work_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN (
    'ATTACH_CURVE_SCREENSHOT', 'MEASURE_ROAST_COLOUR', 'TASTE_ROAST',
    'CONTROLLED_COMPARISON', 'CONCLUDE_EXPERIMENT', 'REVIEW_HISTORICAL_SOURCE_STATUS'
  )),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'COMPLETED', 'DISMISSED')),
  created_at TEXT NOT NULL,
  actionable_at TEXT,
  completed_at TEXT,
  roast_id TEXT REFERENCES roasts(id),
  lot_id TEXT,
  experiment_id TEXT REFERENCES experiments(id),
  note TEXT,
  CHECK (roast_id IS NOT NULL OR lot_id IS NOT NULL OR experiment_id IS NOT NULL),
  CHECK (
    (status = 'PENDING' AND completed_at IS NULL)
    OR status = 'DISMISSED'
    OR (status = 'COMPLETED' AND completed_at IS NOT NULL)
  )
);

CREATE TABLE roast_colour_measurements (
  id TEXT PRIMARY KEY,
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  value REAL NOT NULL,
  scale TEXT NOT NULL,
  device TEXT,
  sample_form TEXT NOT NULL CHECK (sample_form IN ('WHOLE_BEAN', 'GROUND')),
  measured_at TEXT NOT NULL,
  source_classification TEXT NOT NULL CHECK (source_classification IN (
    'REAL_ARTIFACT', 'MANUALLY_ATTESTED_REAL', 'DEMO_FIXTURE',
    'GENERATED_EXAMPLE', 'UNVERIFIED_HISTORICAL'
  ))
);

CREATE TABLE roast_attachments (
  id TEXT PRIMARY KEY,
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('CURVE_SCREENSHOT', 'ROAST_IMAGE', 'OTHER')),
  file_name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  content_hash TEXT,
  created_at TEXT NOT NULL,
  imported_at TEXT,
  source_classification TEXT NOT NULL CHECK (source_classification IN (
    'REAL_ARTIFACT', 'MANUALLY_ATTESTED_REAL', 'DEMO_FIXTURE',
    'GENERATED_EXAMPLE', 'UNVERIFIED_HISTORICAL'
  )),
  storage_key TEXT CHECK (
    storage_key IS NULL OR storage_key GLOB '[0-9a-f][0-9a-f]/[0-9a-f][0-9a-f]/[0-9a-f]*'
  )
);

CREATE TABLE roast_source_attestations (
  id TEXT PRIMARY KEY,
  roast_id TEXT NOT NULL REFERENCES roasts(id) ON DELETE CASCADE,
  previous_classification TEXT NOT NULL CHECK (previous_classification IN (
    'REAL_ARTIFACT', 'MANUALLY_ATTESTED_REAL', 'DEMO_FIXTURE',
    'GENERATED_EXAMPLE', 'UNVERIFIED_HISTORICAL'
  )),
  new_classification TEXT NOT NULL CHECK (new_classification IN (
    'REAL_ARTIFACT', 'MANUALLY_ATTESTED_REAL', 'DEMO_FIXTURE',
    'GENERATED_EXAMPLE', 'UNVERIFIED_HISTORICAL'
  )),
  changed_at TEXT NOT NULL,
  note TEXT
);

CREATE TABLE roast_comparisons (
  id TEXT PRIMARY KEY,
  roast_a_id TEXT NOT NULL REFERENCES roasts(id),
  roast_b_id TEXT NOT NULL REFERENCES roasts(id),
  evaluation_method TEXT NOT NULL CHECK (evaluation_method IN ('CUPPING', 'BREWED', 'ESPRESSO', 'OTHER')),
  blind_vs_known TEXT NOT NULL CHECK (blind_vs_known IN ('BLIND', 'KNOWN')),
  evaluated_at TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('PREFERRED_A', 'PREFERRED_B', 'NO_DIFFERENCE', 'INCONCLUSIVE')),
  note TEXT,
  created_at TEXT NOT NULL,
  CHECK (roast_a_id <> roast_b_id)
);

-- A temporary assertion row turns a failed precondition into a statement
-- failure, which makes D1 roll back the whole batch. Successful batches delete
-- their guard before commit, so this table is always empty outside a batch.
CREATE TABLE atomic_guards (
  id TEXT PRIMARY KEY,
  ok INTEGER NOT NULL CHECK (ok = 1)
);

CREATE INDEX machine_batch_profiles_by_machine ON machine_batch_profiles(machine_id, nominal_batch_size_g);
CREATE INDEX profile_calibrations_by_profile ON profile_calibrations(profile_id, approved_at, id);
CREATE INDEX roast_core_list ON roast_core(roast_date DESC, batch DESC, roast_id);
CREATE INDEX roast_core_lot_profile ON roast_core(green_lot_id, machine_batch_profile_id, roast_date);
CREATE UNIQUE INDEX roast_core_one_reference_per_lot ON roast_core(green_lot_id) WHERE is_reference = 1;
CREATE UNIQUE INDEX roast_events_one_live_observation ON roast_events(roast_id, milestone)
  WHERE initial_capture_source = 'CAPTURED_LIVE';
CREATE INDEX roast_events_by_roast_occurred ON roast_events(roast_id, at_seconds, occurred_at, id);
CREATE INDEX deferred_work_items_actionable ON deferred_work_items(status, actionable_at, created_at);
CREATE INDEX roast_colour_by_roast ON roast_colour_measurements(roast_id, measured_at, id);
CREATE INDEX roast_attachments_by_roast ON roast_attachments(roast_id, created_at, id);
CREATE INDEX roast_attestations_by_roast ON roast_source_attestations(roast_id, changed_at, id);
CREATE INDEX roast_comparisons_by_a ON roast_comparisons(roast_a_id, evaluated_at, id);
CREATE INDEX roast_comparisons_by_b ON roast_comparisons(roast_b_id, evaluated_at, id);

CREATE TRIGGER roast_plan_snapshot_immutable
  BEFORE UPDATE OF plan_snapshot_json ON roast_core
  WHEN OLD.plan_snapshot_json IS NOT NEW.plan_snapshot_json
  BEGIN SELECT RAISE(ABORT, 'accepted roast plan snapshots are immutable'); END;

CREATE TRIGGER roast_status_updates_work_item
  AFTER UPDATE OF status ON roasts
  WHEN EXISTS (SELECT 1 FROM roast_core WHERE roast_id = NEW.id)
  BEGIN
    DELETE FROM roast_work_items WHERE roast_id = NEW.id;
    INSERT INTO roast_work_items (id, roast_id, kind, status)
    SELECT 'work-' || NEW.id, NEW.id,
      CASE NEW.status
        WHEN 'DRAFT' THEN 'ADD_DETAILS'
        WHEN 'RESTING' THEN 'WAIT'
        WHEN 'READY' THEN 'CUP_NOW'
      END,
      'PENDING'
    WHERE NEW.status IN ('DRAFT', 'RESTING', 'READY');
  END;

CREATE TRIGGER roast_attachments_immutable_update
  BEFORE UPDATE ON roast_attachments
  BEGIN SELECT RAISE(ABORT, 'roast attachments are immutable'); END;

CREATE TRIGGER roast_attachments_immutable_delete
  BEFORE DELETE ON roast_attachments
  BEGIN SELECT RAISE(ABORT, 'roast attachments are immutable'); END;
