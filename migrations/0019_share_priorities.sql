-- Whether whoever my list is shared with sees my priorities (0016) among the dreams they see: 1 only once the owner says so,
-- for that share of the list (dream_id=''). What they get is a position among those dreams, worked out at each request, and
-- never the rank itself. This only adds; the code from before does not see it, and shows them to nobody.
-- In a locked category nothing of this is here: the choice and the positions are encrypted.
ALTER TABLE dream_shares ADD COLUMN ranks INTEGER NOT NULL DEFAULT 0;
