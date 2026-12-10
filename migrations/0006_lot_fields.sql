ALTER TABLE green_lots ADD COLUMN short_name TEXT;
ALTER TABLE green_lots ADD COLUMN region TEXT;
ALTER TABLE green_lots ADD COLUMN altitude_min_m INTEGER;
ALTER TABLE green_lots ADD COLUMN altitude_max_m INTEGER;
ALTER TABLE green_lots ADD COLUMN supplier TEXT;
ALTER TABLE green_lots ADD COLUMN crop_year TEXT;
ALTER TABLE green_lots ADD COLUMN received_grams INTEGER;

-- Stock becomes received minus charges. Received is set so no lot's stock moves.
UPDATE green_lots SET received_grams = remaining_grams + COALESCE(
  (SELECT SUM(green_in_grams) FROM roast_core WHERE roast_core.green_lot_id = green_lots.id), 0);
