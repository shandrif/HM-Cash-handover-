-- Handovers an admin removed to reopen a shift. Each row keeps the full original record as JSON.
CREATE TABLE removed_submissions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id INTEGER NOT NULL,
  store_id      INTEGER NOT NULL,
  business_date TEXT NOT NULL,
  shift         TEXT NOT NULL,
  version       INTEGER NOT NULL,
  record        TEXT NOT NULL,
  removed_by    INTEGER NOT NULL,
  removed_at    INTEGER NOT NULL
);
CREATE INDEX removed_store_date ON removed_submissions (store_id, business_date);
