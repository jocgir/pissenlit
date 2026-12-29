-- Several locked categories, opened together by one passphrase. This only adds.
--
-- The garden there was becomes the « root »: its passphrase, its recovery code and its passkeys open the others. Each other
-- one is a row of dream_gardens too, with its own keys, entries, photos and guest.
-- root: the garden that opens this one; null for the root itself. Such a row has its own id in `owner`, and nothing in pass,
--   salt and recovery: its owner is its root's. So the unique index (one garden per owner) stays as it is, and code from
--   before, which looks for a garden by its owner, finds the root and never one it would not understand. Not a foreign key:
--   that code would erase an old root alone, and must be able to; those left behind are erased by the code that knows them.
-- ring: this garden's master key, encrypted by the root's.
-- own: the root only; what its owner alone reads (the order of these categories), encrypted by its master key.
ALTER TABLE dream_gardens ADD COLUMN root TEXT;
ALTER TABLE dream_gardens ADD COLUMN ring BLOB;
ALTER TABLE dream_gardens ADD COLUMN own BLOB;
CREATE INDEX dream_gardens_root ON dream_gardens(root) WHERE root IS NOT NULL;
