-- Whether the form of a new dream starts on « like my list » rather than « private »: each person's choice for their own
-- list, off until they make it. This only adds. The server never applies it by itself: a dream whose request does not say
-- who sees it stays private, so a page from before this cannot show one by mistake.
ALTER TABLE dream_lists ADD COLUMN follow INTEGER NOT NULL DEFAULT 0;
