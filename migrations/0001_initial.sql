-- Pissenlit's tables. They live in Pigeon's database, so every name starts with « dream », and they are tracked apart
-- (migrations_table = pissenlit_migrations). Nothing here touches a table of Pigeon's.
-- An owner is an account of descaps.ca (the shared database, Potluck's): only its id is kept here.

-- One row per person who keeps a list. id: the list's public name in addresses (never the account's id).
-- link: the secret read-only link's token, or NULL when there is none. hidden: the categories left out, a JSON array.
CREATE TABLE dream_lists (
  owner   TEXT PRIMARY KEY,
  id      TEXT NOT NULL UNIQUE,
  name    TEXT NOT NULL,
  link    TEXT UNIQUE,
  hidden  TEXT NOT NULL DEFAULT '[]',
  created TEXT NOT NULL
);

-- since_kind: year (since_at is a year), about (a year too, but approximate), childhood (NULL), day (a date).
-- audience: list (whoever sees the list), some (only its own shares), private (the owner alone).
-- inbox: 1 while the find is « to sort », seen by its owner alone. deleted: when it was put in the bin, kept 30 days.
-- photo, memory_photo: the version of each photo (dream_photos), 0 without one.
CREATE TABLE dreams (
  id           TEXT PRIMARY KEY,
  owner        TEXT NOT NULL,
  title        TEXT NOT NULL,
  category     TEXT NOT NULL,
  since_kind   TEXT NOT NULL CHECK (since_kind IN ('year', 'about', 'childhood', 'day')),
  since_at     TEXT,
  why          TEXT,
  url          TEXT,
  status       TEXT NOT NULL DEFAULT 'someday' CHECK (status IN ('someday', 'planned', 'ongoing', 'done')),
  due          TEXT,
  done_on      TEXT,
  thanks       TEXT,
  memory       TEXT,
  steps        TEXT NOT NULL DEFAULT '[]',
  audience     TEXT NOT NULL DEFAULT 'list' CHECK (audience IN ('list', 'some', 'private')),
  inbox        INTEGER NOT NULL DEFAULT 0,
  photo        INTEGER NOT NULL DEFAULT 0,
  memory_photo INTEGER NOT NULL DEFAULT 0,
  created      TEXT NOT NULL,
  updated      TEXT NOT NULL,
  deleted      TEXT
);
CREATE INDEX dreams_owner ON dreams(owner);

-- Whom the list (dream_id = '') or one dream is shared with: groups, families (sub-groups) and members of Potluck.
-- Who is in a group is read in Potluck's database each time, so leaving a group ends the access.
CREATE TABLE dream_shares (
  owner    TEXT NOT NULL,
  dream_id TEXT NOT NULL DEFAULT '',
  kind     TEXT NOT NULL CHECK (kind IN ('group', 'family', 'member')),
  target   TEXT NOT NULL,
  group_id TEXT NOT NULL,
  PRIMARY KEY (owner, dream_id, target)
);
CREATE INDEX dream_shares_target ON dream_shares(target);

-- The journal: its owner's alone, even when the dream is shared.
CREATE TABLE dream_notes (
  id       TEXT PRIMARY KEY,
  dream_id TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  text     TEXT NOT NULL,
  created  TEXT NOT NULL
);
CREATE INDEX dream_notes_dream ON dream_notes(dream_id);

-- kind: dream (what is dreamed of) or memory (the day it came true).
CREATE TABLE dream_photos (
  dream_id TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL CHECK (kind IN ('dream', 'memory')),
  type     TEXT NOT NULL,
  data     BLOB NOT NULL,
  PRIMARY KEY (dream_id, kind)
);
