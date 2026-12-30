-- « For when? »: a deadline the app can read and sort by, beside « due », whose words stay as they were typed. This only
-- adds; no phrase is guessed into a date, and the code from before does not see it and still works.
-- due_kind: NULL when not specified, else year (due_at is a year), about (the month it leads to), month (a month), spring,
-- summer, autumn, winter (its first month, which says of which hemisphere), or day (a date). No CHECK, as one could not
-- change without building the table again: the server checks it (shared/dream.ts, readDue).
ALTER TABLE dreams ADD COLUMN due_kind TEXT;
ALTER TABLE dreams ADD COLUMN due_at TEXT;
