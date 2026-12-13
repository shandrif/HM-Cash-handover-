-- Ops structure on stores
ALTER TABLE stores ADD COLUMN region TEXT NOT NULL DEFAULT '';
ALTER TABLE stores ADD COLUMN area_manager TEXT NOT NULL DEFAULT '';
ALTER TABLE stores ADD COLUMN rom TEXT NOT NULL DEFAULT '';

-- Accounts: generated passwords must be replaced at first sign-in
ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login_at INTEGER;

-- Night rows hold full-day figures; gross/returns kept so summaries need no JSON parsing
ALTER TABLE submissions ADD COLUMN gross REAL NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN returns REAL NOT NULL DEFAULT 0;
CREATE INDEX submissions_store_date ON submissions (store_id, business_date);

-- Head-office settings (variance thresholds), one JSON value per key
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Failed sign-ins, for lockout by username and by IP
CREATE TABLE login_failures (
  id       INTEGER PRIMARY KEY,
  username TEXT NOT NULL,
  ip       TEXT NOT NULL,
  at       INTEGER NOT NULL
);
CREATE INDEX login_failures_user ON login_failures (username, at);
CREATE INDEX login_failures_ip ON login_failures (ip, at);

CREATE INDEX sessions_user ON sessions (user_id);

-- name of the person who handed over, kept as a column for summaries
ALTER TABLE submissions ADD COLUMN cashier TEXT NOT NULL DEFAULT '';
