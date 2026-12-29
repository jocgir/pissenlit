-- Categories of one's own, and the app's under another name or in another order. This only adds.
--
-- dreams.category stays one of the app's, always: for a dream in a category of one's own (dreams.custom), it is the one
-- its drawing comes from. So a page left open, the version before, or a category that is gone still have a place for it.
-- The categories of one's own follow the dreams when their owner changes: the same UPDATE of `owner`, on both tables.
CREATE TABLE dream_categories (
  id      TEXT PRIMARY KEY,
  owner   TEXT NOT NULL,
  name    TEXT NOT NULL,
  drawing TEXT NOT NULL,
  created TEXT NOT NULL
);
CREATE INDEX dream_categories_owner ON dream_categories(owner);

ALTER TABLE dreams ADD COLUMN custom TEXT;

-- names: the app's categories renamed on this list, { id: name }. category_order: ids, the app's and one's own; one that is
-- not there comes after.
ALTER TABLE dream_lists ADD COLUMN names TEXT NOT NULL DEFAULT '{}';
ALTER TABLE dream_lists ADD COLUMN category_order TEXT NOT NULL DEFAULT '[]';
