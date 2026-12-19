-- A saved profile has a name, such as V4.3, and a roast recorded from one keeps it.
ALTER TABLE lot_profiles ADD COLUMN name TEXT;
ALTER TABLE roast_plans ADD COLUMN name TEXT;
