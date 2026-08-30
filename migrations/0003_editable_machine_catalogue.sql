ALTER TABLE machines ADD COLUMN config_key TEXT;
ALTER TABLE machines ADD COLUMN type_text TEXT;

UPDATE machines SET config_key = name WHERE config_key IS NULL;
