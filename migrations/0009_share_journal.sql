-- The journal shared, if its owner says so. This only adds: every share there is, and every note, stay as private as they were.
--
-- journal: 1 when this share (the list's, or one dream's) lets the journal be read too.
-- alone: 1 for a note its owner keeps for themselves, whatever is shared.
ALTER TABLE dream_shares ADD COLUMN journal INTEGER NOT NULL DEFAULT 0 CHECK (journal IN (0, 1));
ALTER TABLE dream_notes ADD COLUMN alone INTEGER NOT NULL DEFAULT 0 CHECK (alone IN (0, 1));

-- Which shares may read a note: those its owner was shown when writing it, or chose afterwards. A note without a row is its
-- owner's alone, so one written while the journal was private never shows by itself, whatever is shared later.
-- scope, target: the share, as in dream_shares (scope is its dream_id, '' for the list's). A row gives nothing without its
-- share: that one must still be there, with its journal at 1, and be the one the dream follows.
CREATE TABLE dream_note_readers (
  note_id TEXT NOT NULL REFERENCES dream_notes(id) ON DELETE CASCADE,
  scope   TEXT NOT NULL,
  target  TEXT NOT NULL,
  PRIMARY KEY (note_id, scope, target)
);
