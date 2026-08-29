/*
 * The machine catalogue becomes something you can maintain: add a roaster,
 * rename it, retire it, delete one that never ran a roast.
 *
 * config_key is the name AUTHORED CONFIGURATION and batch profiles know the
 * machine by, kept apart from the display name so a rename cannot silently
 * detach a machine from its traits, its channels and its plans. Every machine
 * that exists when this runs is an authored one, so its current name IS that
 * key. Null afterwards means "added here, nothing authored describes it".
 *
 * type_text is the Type column for those added machines; authored ones take it
 * from their configuration.
 *
 * Column order matters: the local schema declares these two, in this order, at
 * the end of the machines table, and the parity test compares the two column
 * lists exactly.
 */
ALTER TABLE machines ADD COLUMN config_key TEXT;
ALTER TABLE machines ADD COLUMN type_text TEXT;

UPDATE machines SET config_key = name WHERE config_key IS NULL;
