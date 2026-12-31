-- The reactions to a shared dream, and to the messages of its discussion: one emoji per person on each (server/reactions.ts).
-- This only adds: the code from before does not see it, and erasing a dream or a message there takes these rows with it
-- (ON DELETE CASCADE).

-- message_id: NULL for one on the dream itself. pos: their order, for what is news. AUTOINCREMENT, so that the place of one
-- taken away is never given to a new one, which would then pass for seen. account: an account of descaps.ca, never sent to
-- anyone; name: the one it was signed with. created: when the emoji was last chosen.
CREATE TABLE dream_reactions (
  pos        INTEGER PRIMARY KEY AUTOINCREMENT,
  id         TEXT NOT NULL UNIQUE,
  dream_id   TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES dream_messages(id) ON DELETE CASCADE,
  account    TEXT NOT NULL,
  name       TEXT NOT NULL,
  emoji      TEXT NOT NULL,
  created    TEXT NOT NULL
);
CREATE INDEX dream_reactions_dream ON dream_reactions(dream_id, pos);
CREATE UNIQUE INDEX dream_reactions_one ON dream_reactions(dream_id, account) WHERE message_id IS NULL;
CREATE UNIQUE INDEX dream_reactions_message ON dream_reactions(message_id, account) WHERE message_id IS NOT NULL;

-- When each person reacted, for a day: so many in a minute and in a day, those taken away since included.
CREATE TABLE dream_reaction_sends (
  account TEXT NOT NULL,
  at      TEXT NOT NULL
);
CREATE INDEX dream_reaction_sends_account ON dream_reaction_sends(account, at);

-- How far each person has seen the reactions meant for them: the pos of the last one. Never sent to anyone else.
CREATE TABLE dream_reaction_reads (
  dream_id TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  account  TEXT NOT NULL,
  seen     INTEGER NOT NULL,
  PRIMARY KEY (dream_id, account)
);
