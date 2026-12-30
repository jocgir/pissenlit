-- The discussion of a shared dream: its owner, and whoever signed in sees the dream, read it and write in it
-- (server/talk.ts). Apart from the journal (dream_notes), which stays its owner's alone. This only adds: the code from
-- before does not see it, and erasing a dream there takes these rows with it (ON DELETE CASCADE).

-- pos: their order, for what is unread. AUTOINCREMENT, so that the place of a message erased is never given to a new one,
-- which would then pass for read. author: an account of descaps.ca, never sent to anyone; name: the one it was signed with.
CREATE TABLE dream_messages (
  pos      INTEGER PRIMARY KEY AUTOINCREMENT,
  id       TEXT NOT NULL UNIQUE,
  dream_id TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  author   TEXT NOT NULL,
  name     TEXT NOT NULL,
  text     TEXT NOT NULL,
  created  TEXT NOT NULL
);
CREATE INDEX dream_messages_dream ON dream_messages(dream_id, pos);

-- When each person sent a message, for a day: so many in a minute and in a day, those erased since included.
CREATE TABLE dream_sends (
  account TEXT NOT NULL,
  at      TEXT NOT NULL
);
CREATE INDEX dream_sends_account ON dream_sends(account, at);

-- How far each person has read a discussion: the pos of the last message seen. Never sent to anyone else.
CREATE TABLE dream_reads (
  dream_id TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  account  TEXT NOT NULL,
  seen     INTEGER NOT NULL,
  PRIMARY KEY (dream_id, account)
);

-- 1 once its owner has closed the discussion: it is still read, and nobody writes in it.
ALTER TABLE dreams ADD COLUMN talk_closed INTEGER NOT NULL DEFAULT 0;
