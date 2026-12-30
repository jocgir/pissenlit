-- The journal, shared if its owner chooses to. This only adds, and shares nothing: every share there is starts without it.
-- dream_shares.journal: whether those people read the journal of the dreams the share shows them. NULL: no. An instant: the notes
-- written since. Empty: all of them.
-- dream_notes.alone: 1 for a note kept for its owner alone, whatever the shares say.
ALTER TABLE dream_shares ADD COLUMN journal TEXT;
ALTER TABLE dream_notes ADD COLUMN alone INTEGER NOT NULL DEFAULT 0;
