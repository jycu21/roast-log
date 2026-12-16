-- Batch sizes are whole grams, each roaster's table carries a revision, and a
-- roaster can name one batch size as its default for every coffee.
ALTER TABLE machine_batch_sizes ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE machines ADD COLUMN default_slot_id TEXT;
ALTER TABLE roast_plans ADD COLUMN origin TEXT NOT NULL DEFAULT 'USER' CHECK (origin IN ('USER', 'GENERATED'));
ALTER TABLE roast_core ADD COLUMN weight_status TEXT CHECK (weight_status IN ('NOT_TAKEN'));

-- 833.33 g becomes 833 g. Recorded charges and locked plans keep what was weighed.
UPDATE machine_batch_sizes SET grams = CAST(ROUND(grams) AS INTEGER), revision = revision + 1
  WHERE grams <> CAST(grams AS INTEGER)
    AND NOT EXISTS (SELECT 1 FROM machine_batch_sizes other
      WHERE other.machine_id = machine_batch_sizes.machine_id AND other.grams = CAST(ROUND(machine_batch_sizes.grams) AS INTEGER));
UPDATE roast_plans SET grams = CAST(ROUND(grams) AS INTEGER), revision = revision + 1,
    sheet_json = CASE WHEN json_extract(sheet_json, '$.nominalGrams') IS NULL THEN sheet_json
      ELSE json_set(sheet_json, '$.nominalGrams', CAST(ROUND(json_extract(sheet_json, '$.nominalGrams')) AS INTEGER)) END
  WHERE roast_id IS NULL AND grams <> CAST(grams AS INTEGER);
UPDATE OR IGNORE lot_profiles SET grams = CAST(ROUND(grams) AS INTEGER) WHERE grams <> CAST(grams AS INTEGER);

-- Stops here if a rounded size would collide with one already saved.
CREATE TABLE whole_gram_check (fractional INTEGER NOT NULL CHECK (fractional = 0));
INSERT INTO whole_gram_check SELECT
  (SELECT COUNT(*) FROM machine_batch_sizes WHERE grams <> CAST(grams AS INTEGER)) +
  (SELECT COUNT(*) FROM roast_plans WHERE roast_id IS NULL AND grams <> CAST(grams AS INTEGER)) +
  (SELECT COUNT(*) FROM lot_profiles WHERE grams <> CAST(grams AS INTEGER));
DROP TABLE whole_gram_check;
