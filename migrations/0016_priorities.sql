-- One's priorities, and how likely a dream is: for its owner alone, never sent to anyone else. This only adds; the code from
-- before does not see it and still works.
-- odds: NULL when not said, else a level from 1 (nearly done) to 5 (a bit crazy); odds_theme: whose words say it (shared/dream.ts,
-- ODDS_THEMES): both, or neither. No CHECK, as one could not change without building the table again: the server checks them.
-- rank: its place among those of its category, as text compared byte by byte (shared/dream.ts, rankOf). NULL for one never
-- placed: it goes by when it was added.
ALTER TABLE dreams ADD COLUMN odds INTEGER;
ALTER TABLE dreams ADD COLUMN odds_theme TEXT;
ALTER TABLE dreams ADD COLUMN rank TEXT;
-- The theme a dream not answered yet starts with. NULL: the first one.
ALTER TABLE dream_lists ADD COLUMN odds_theme TEXT;
