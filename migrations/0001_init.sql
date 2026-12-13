CREATE TABLE stores (
  id        INTEGER PRIMARY KEY,
  code      TEXT NOT NULL UNIQUE,
  name      TEXT NOT NULL,
  city      TEXT NOT NULL DEFAULT '',
  terminals TEXT NOT NULL DEFAULT '[]', -- JSON [{tid, channel}]
  active    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('store', 'admin')),
  store_id      INTEGER REFERENCES stores(id),
  password_hash TEXT NOT NULL, -- pbkdf2$iterations$salt$hash
  active        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);

CREATE TABLE submissions (
  id            INTEGER PRIMARY KEY,
  store_id      INTEGER NOT NULL REFERENCES stores(id),
  business_date TEXT NOT NULL, -- YYYY-MM-DD
  shift         TEXT NOT NULL CHECK (shift IN ('morning', 'night')),
  data          TEXT NOT NULL, -- JSON ShiftInput
  net           REAL NOT NULL,
  delivery      REAL NOT NULL,
  app           REAL NOT NULL,
  pos_card      REAL NOT NULL,
  terminal      REAL NOT NULL,
  cash          REAL NOT NULL,
  expected_cash REAL NOT NULL,
  cash_diff     REAL NOT NULL,
  card_diff     REAL NOT NULL,
  submitted_at  INTEGER NOT NULL, -- epoch ms
  submitted_by  INTEGER NOT NULL REFERENCES users(id),
  late          INTEGER NOT NULL DEFAULT 0,
  UNIQUE (store_id, business_date, shift)
);

CREATE INDEX submissions_date ON submissions (business_date);
