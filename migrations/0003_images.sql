-- Up to twelve photos of a dream, and twelve of the day it came true, each with its credit. pos: their order, the main one
-- first. bytes: the size of data, in the index, so that adding sizes up never reads a photo; data comes last for the same
-- reason. dreams.photo and dreams.memory_photo, which said whether there was one, are no longer read.
CREATE TABLE dream_images (
  id       TEXT PRIMARY KEY,
  dream_id TEXT NOT NULL REFERENCES dreams(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL CHECK (kind IN ('dream', 'memory')),
  pos      INTEGER NOT NULL,
  type     TEXT NOT NULL,
  bytes    INTEGER NOT NULL,
  author   TEXT,
  license  TEXT,
  source   TEXT,
  data     BLOB NOT NULL
);
CREATE INDEX dream_images_dream ON dream_images(dream_id, kind, pos, bytes);

-- The photos there are, copied. dream_photos stays for now, as it was; the code from before still writes in it until the
-- new one is online, and what it writes follows here. The new code only takes away from it a photo that is removed.
INSERT INTO dream_images (id, dream_id, kind, pos, type, bytes, data)
  SELECT dream_id || '-' || kind, dream_id, kind, 0, type, LENGTH(data), data FROM dream_photos;

CREATE TRIGGER dream_photos_added AFTER INSERT ON dream_photos BEGIN
  INSERT INTO dream_images (id, dream_id, kind, pos, type, bytes, data)
    VALUES (NEW.dream_id || '-' || NEW.kind, NEW.dream_id, NEW.kind, 0, NEW.type, LENGTH(NEW.data), NEW.data);
END;
CREATE TRIGGER dream_photos_changed AFTER UPDATE ON dream_photos BEGIN
  UPDATE dream_images SET type = NEW.type, bytes = LENGTH(NEW.data), data = NEW.data WHERE id = NEW.dream_id || '-' || NEW.kind;
END;
CREATE TRIGGER dream_photos_removed AFTER DELETE ON dream_photos BEGIN
  DELETE FROM dream_images WHERE id = OLD.dream_id || '-' || OLD.kind;
END;
