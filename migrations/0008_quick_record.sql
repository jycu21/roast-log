-- Quick record: a roast is saved during the session as a draft, with the time
-- it came off the roaster, and finished afterwards.

ALTER TABLE roast_core ADD COLUMN roasted_at TEXT;

-- A draft's photos go with it when the draft is deleted. A roast is marked
-- ABORTED in the same write before it is deleted. Every other attachment
-- stays immutable.
DROP TRIGGER roast_attachments_immutable_delete;
CREATE TRIGGER roast_attachments_immutable_delete
  BEFORE DELETE ON roast_attachments
  WHEN (SELECT status FROM roasts WHERE id = OLD.roast_id) NOT IN ('DRAFT', 'ABORTED')
  BEGIN SELECT RAISE(ABORT, 'roast attachments are immutable'); END;
