-- Kaleido M2 and Probat P12 were never real roasters: they came in as examples
-- while the app was built. They are no longer seeded, so their rows go, unless
-- a roast, plan or lot profile names one.
DELETE FROM machines
WHERE id IN ('machine-kaleido-m2', 'machine-probat-p12')
  AND NOT EXISTS (SELECT 1 FROM roast_core WHERE roaster_id = machines.id)
  AND NOT EXISTS (SELECT 1 FROM roast_plans WHERE roaster_id = machines.id)
  AND NOT EXISTS (SELECT 1 FROM lot_profiles WHERE roaster_id = machines.id);
