-- Where a plan expects dry end and first crack along rising BT.
ALTER TABLE roast_plans ADD COLUMN milestones_json TEXT;
