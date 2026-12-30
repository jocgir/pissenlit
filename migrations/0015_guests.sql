-- People outside my groups, invited by an address to see what I share (server/guests.ts). This only adds. What is shared with
-- them is in dream_shares and dream_note_readers like the rest: target is this id, which begins with « guest: »; kind says
-- 'member' (the CHECK there knows no other) and group_id 'guest:'. No member's id has a « : »: the code from before finds
-- nobody there, and gives nothing.
--
-- email: the address, as the accounts write it, until someone who has confirmed it accepts; then it is erased and account says
-- who. name: the one they went by when they accepted. refused: the account that said no: it is not asked again, and its owner
-- sees it wait as before, or it would tell that the address has an account. same: the guest this one became, when the same person
-- accepted twice: nothing is shared with this row any more, but a page still open names it. expires: until when the invitation waits; after that the row is deleted.
CREATE TABLE dream_guests (
  id      TEXT PRIMARY KEY CHECK (id LIKE 'guest:%'),
  owner   TEXT NOT NULL,
  email   TEXT,
  account TEXT,
  name    TEXT NOT NULL DEFAULT '',
  expires TEXT,
  refused TEXT,
  same    TEXT,
  created TEXT NOT NULL,
  CHECK ((email IS NULL) <> (account IS NULL)),
  CHECK ((email IS NULL) = (expires IS NULL))
);
-- One invitation waits per address.
CREATE UNIQUE INDEX dream_guests_email ON dream_guests(owner, email) WHERE email IS NOT NULL;
CREATE INDEX dream_guests_account ON dream_guests(account);
CREATE INDEX dream_guests_waiting ON dream_guests(email) WHERE email IS NOT NULL;
