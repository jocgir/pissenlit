-- The garden: entries that only their owner, and at most one person they choose, can read. The browser encrypts everything
-- before sending it (src/ui/garden/crypto.ts): these tables hold ids, sizes, times and opaque bytes, never a word in clear.
-- Nothing here refers to a dream or a list, and nothing of those refers to a garden.

-- One garden in use per owner. id: made by the browser, part of what is encrypted. deleted: when it was turned off, kept 30 days.
-- pass, recovery: the garden's master key, encrypted by the passphrase's key (salt, iterations) and by the recovery code's.
-- data_key: the key of the entries and photos, encrypted by the master key. gen: its number, one more at each new data key.
-- token: a SHA-256 of what the browser derives from the master key; whoever changes something shows they opened the garden.
-- idx: the encrypted list of the entries and their versions. rev: one more at each change of it. keys_rev: the same for pass and recovery.
-- rotation: the change of data key under way, whose rows wait under gen + 1.
CREATE TABLE dream_gardens (
  id         TEXT PRIMARY KEY,
  owner      TEXT NOT NULL,
  pass       BLOB NOT NULL,
  salt       BLOB NOT NULL,
  iterations INTEGER NOT NULL,
  recovery   BLOB NOT NULL,
  data_key   BLOB NOT NULL,
  token      TEXT NOT NULL,
  gen        INTEGER NOT NULL DEFAULT 1,
  rev        INTEGER NOT NULL DEFAULT 1,
  keys_rev   INTEGER NOT NULL DEFAULT 1,
  idx        BLOB NOT NULL,
  rotation   TEXT,
  created    TEXT NOT NULL,
  updated    TEXT NOT NULL,
  deleted    TEXT
);
CREATE UNIQUE INDEX dream_gardens_owner ON dream_gardens(owner) WHERE deleted IS NULL;
CREATE INDEX dream_gardens_deleted ON dream_gardens(deleted) WHERE deleted IS NOT NULL;

CREATE TABLE dream_garden_entries (
  garden  TEXT NOT NULL REFERENCES dream_gardens(id) ON DELETE CASCADE,
  gen     INTEGER NOT NULL,
  id      TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated TEXT NOT NULL,
  deleted TEXT,
  data    BLOB NOT NULL,
  PRIMARY KEY (garden, gen, id)
);
CREATE INDEX dream_garden_entries_deleted ON dream_garden_entries(deleted) WHERE deleted IS NOT NULL;

-- kept: 0 from the moment a photo is sent until its entry is saved with it. bytes: the size of data, in the index, so that
-- adding sizes up never reads a photo.
CREATE TABLE dream_garden_photos (
  garden  TEXT NOT NULL REFERENCES dream_gardens(id) ON DELETE CASCADE,
  gen     INTEGER NOT NULL,
  id      TEXT NOT NULL,
  entry   TEXT NOT NULL,
  kept    INTEGER NOT NULL DEFAULT 0,
  bytes   INTEGER NOT NULL,
  created TEXT NOT NULL,
  data    BLOB NOT NULL,
  PRIMARY KEY (garden, gen, id)
);
CREATE INDEX dream_garden_photos_entry ON dream_garden_photos(garden, gen, entry, kept, bytes);
CREATE INDEX dream_garden_photos_waiting ON dream_garden_photos(created) WHERE kept=0;

-- The one other person. account and member: who they are, both checked at each request, with the owner's groups.
-- invite: the data key encrypted by the invitation's code, until expires; then wrap: the same by their own passphrase.
-- token: a SHA-256 of what the browser derives from the data key; the guest shows it to set their passphrase.
-- ended: their access is over, at once; the row goes away with the change of data key.
CREATE TABLE dream_garden_guests (
  garden     TEXT PRIMARY KEY REFERENCES dream_gardens(id) ON DELETE CASCADE,
  account    TEXT NOT NULL,
  member     TEXT NOT NULL,
  gen        INTEGER NOT NULL,
  invite     BLOB,
  expires    TEXT,
  wrap       BLOB,
  salt       BLOB,
  iterations INTEGER,
  token      TEXT NOT NULL,
  created    TEXT NOT NULL,
  ended      TEXT
);
CREATE INDEX dream_garden_guests_account ON dream_garden_guests(account);
