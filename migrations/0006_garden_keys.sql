-- The garden opened by Face ID, Touch ID or a fingerprint: one more envelope around the same key, for each passkey its owner
-- or its guest turned on. The browser makes it with a secret that the passkey alone gives, on the device (WebAuthn's PRF);
-- the server sees neither that secret nor the key. Purely additive: the passphrase and the recovery code stay as they are.

-- id: the passkey's credential id, which is no secret. guest: 1 when it is the guest's, 0 when it is the owner's.
-- wrap: the garden's master key (the owner's) or its data key gen (the guest's), encrypted by the passkey's secret.
-- name: what the person calls the device, encrypted too.
CREATE TABLE dream_garden_keys (
  garden  TEXT NOT NULL REFERENCES dream_gardens(id) ON DELETE CASCADE,
  id      TEXT NOT NULL,
  guest   INTEGER NOT NULL,
  gen     INTEGER NOT NULL,
  wrap    BLOB NOT NULL,
  name    BLOB NOT NULL,
  created TEXT NOT NULL,
  PRIMARY KEY (garden, id)
);
