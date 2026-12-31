-- « Since the age of 8 » and « before I am 50 »: the age that was typed, and nothing of the date of birth, which stays on the
-- account (the shared database). This only adds.
-- since_age: with since_kind 'childhood', which the code from before reads as such; since_at is then the year of that age, or
-- NULL when the account has no date of birth. due_age: with due_kind 'age' (0012); due_at likewise. The years are worked out
-- by the server for the owner signed in, and again once their date has changed (server/ages.ts); the ages stay as typed.
ALTER TABLE dreams ADD COLUMN since_age INTEGER;
ALTER TABLE dreams ADD COLUMN due_age INTEGER;
