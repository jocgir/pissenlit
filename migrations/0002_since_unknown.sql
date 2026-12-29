-- « Not specified », for since when a dream is dreamed of: since_known is 0, and since_kind and since_at then mean nothing.
-- A column of its own, as since_kind's CHECK cannot change without building the table again, and dropping « dreams » would
-- take the journal and the photos with it (ON DELETE CASCADE). The code from before does not see it and still works.
ALTER TABLE dreams ADD COLUMN since_known INTEGER NOT NULL DEFAULT 1 CHECK (since_known IN (0, 1));
