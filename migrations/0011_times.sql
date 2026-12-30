-- A dream can come true more than once. This only adds, and changes no row: the time a dream already came true stays in its
-- own columns (done_on, thanks, memory) and is its first one; the others are here. So a page, or a version, from before this
-- reads and writes that first one as it always did, and never touches the others.
-- done_on, here and in dreams: a day (2024-08-17), a month (2024-08), a year (2024); « ~ » before a year or a month: about then.
CREATE TABLE dream_times (
  id       TEXT PRIMARY KEY,
  dream_id TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  done_on  TEXT NOT NULL,
  thanks   TEXT,
  memory   TEXT,
  created  TEXT NOT NULL
);
CREATE INDEX dream_times_dream ON dream_times(dream_id);

-- The id of the time in the dream's own columns; NULL for the one that was always there. Once that one is removed, another
-- takes its place under its own id, and a page from before, which does not say which one it means, no longer changes it.
ALTER TABLE dreams ADD COLUMN first_time TEXT;

-- The time a memory's photo belongs to; NULL: the one in the dream's own columns.
ALTER TABLE dream_images ADD COLUMN time TEXT;

-- 1: it came true, and its owner would like to do it again: it stays among the dreams to come, with its memories.
ALTER TABLE dreams ADD COLUMN again INTEGER NOT NULL DEFAULT 0;
