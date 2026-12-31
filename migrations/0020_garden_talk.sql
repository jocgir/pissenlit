-- The discussion of a dream in a locked category that is open to someone (server/garden-talk.ts). The browser encrypts each
-- message with the category's data key: here are only who wrote it (the owner or the guest), when, on which entry, and its size
-- to the kilobyte. This only adds.
--
-- Once there are messages, the code from before must not come back: it changes the data key without them.

-- pos: their order in the garden, from dream_gardens.said, never given twice. guest: 1 when the guest's token wrote it.
-- since: the data key it was written under, which tells the present guest from an earlier one; 0 for one put back from a backup.
-- how: 0 written here; copied by the owner's page, 1 with a dream that moved, 2 from a backup.
-- created: when it came here; when it was first written is within data. bytes: the size of data, for the index.
CREATE TABLE dream_garden_messages (
  garden  TEXT NOT NULL REFERENCES dream_gardens(id) ON DELETE CASCADE,
  gen     INTEGER NOT NULL,
  id      TEXT NOT NULL,
  entry   TEXT NOT NULL,
  pos     INTEGER NOT NULL,
  guest   INTEGER NOT NULL,
  since   INTEGER NOT NULL,
  how     INTEGER NOT NULL,
  created TEXT NOT NULL,
  bytes   INTEGER NOT NULL,
  data    BLOB NOT NULL,
  PRIMARY KEY (garden, gen, id)
);
CREATE INDEX dream_garden_messages_entry ON dream_garden_messages(garden, gen, entry, guest, bytes);
CREATE INDEX dream_garden_messages_pos ON dream_garden_messages(garden, gen, pos);

-- How far the owner (guest 0) and the guest (1) have read, encrypted: the server knows when, not what.
CREATE TABLE dream_garden_reads (
  garden TEXT NOT NULL REFERENCES dream_gardens(id) ON DELETE CASCADE,
  guest  INTEGER NOT NULL,
  data   BLOB NOT NULL,
  PRIMARY KEY (garden, guest)
);

-- 1 once its owner has closed the discussion: it is still read, and nobody writes in it.
ALTER TABLE dream_garden_entries ADD COLUMN closed INTEGER NOT NULL DEFAULT 0;
-- The last pos given.
ALTER TABLE dream_gardens ADD COLUMN said INTEGER NOT NULL DEFAULT 0;
