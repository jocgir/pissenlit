-- One's priorities, and how likely a dream is: for its owner alone, never sent to anyone else. This only adds; the code from
-- before does not see it and still works.
-- odds: NULL when not said, else near, possible or crazy (shared/dream.ts, ODDS). No CHECK, as one could not change without
-- building the table again: the server checks it.
-- rank: its place among those of its category, as text compared byte by byte (shared/dream.ts, rankOf). NULL for one never
-- placed: it goes by when it was added.
ALTER TABLE dreams ADD COLUMN odds TEXT;
ALTER TABLE dreams ADD COLUMN rank TEXT;
