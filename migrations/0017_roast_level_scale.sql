-- Roast level moves from a judgement against the aim to a level:
-- Ultra light, Light, Medium, Medium dark, Dark, Too dark. Saved cuppings take the closest level.
UPDATE roast_core
SET cupping_json = json_set(cupping_json, '$.verdict', CASE json_extract(cupping_json, '$.verdict')
  WHEN 'TOO_LIGHT' THEN 'ULTRA_LIGHT'
  WHEN 'SLIGHTLY_LIGHT' THEN 'LIGHT'
  WHEN 'RIGHT' THEN 'MEDIUM'
  WHEN 'SLIGHTLY_DARK' THEN 'MEDIUM_DARK'
END)
WHERE cupping_json IS NOT NULL
  AND json_extract(cupping_json, '$.verdict') IN ('TOO_LIGHT', 'SLIGHTLY_LIGHT', 'RIGHT', 'SLIGHTLY_DARK');
