-- Whether how likely a dream is (0016) is shown to those who see it: 1 only once its owner says so, for that dream. This only adds;
-- the code from before does not see it, and shows it to nobody.
ALTER TABLE dreams ADD COLUMN odds_shown INTEGER NOT NULL DEFAULT 0;
