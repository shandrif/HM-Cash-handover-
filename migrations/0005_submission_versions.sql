-- Handovers are final once submitted. A mistake is fixed by submitting the shift again as a new
-- handover: the earlier one stays on record (current = 0, replaced_at set) and the newest counts.
CREATE TABLE submissions_v (
  id            INTEGER PRIMARY KEY,
  store_id      INTEGER NOT NULL REFERENCES stores(id),
  business_date TEXT NOT NULL,
  shift         TEXT NOT NULL CHECK (shift IN ('morning', 'night')),
  data          TEXT NOT NULL,
  net           REAL NOT NULL,
  delivery      REAL NOT NULL,
  app           REAL NOT NULL,
  pos_card      REAL NOT NULL,
  terminal      REAL NOT NULL,
  cash          REAL NOT NULL,
  expected_cash REAL NOT NULL,
  cash_diff     REAL NOT NULL,
  card_diff     REAL NOT NULL,
  submitted_at  INTEGER NOT NULL,
  submitted_by  INTEGER NOT NULL REFERENCES users(id),
  late          INTEGER NOT NULL DEFAULT 0,
  gross         REAL NOT NULL DEFAULT 0,
  returns       REAL NOT NULL DEFAULT 0,
  cashier       TEXT NOT NULL DEFAULT '',
  online        REAL NOT NULL DEFAULT 0,
  online_card   REAL NOT NULL DEFAULT 0,
  version       INTEGER NOT NULL DEFAULT 1,
  current       INTEGER NOT NULL DEFAULT 1,
  replaced_at   INTEGER
);
INSERT INTO submissions_v (id, store_id, business_date, shift, data, net, delivery, app, pos_card, terminal, cash, expected_cash,
  cash_diff, card_diff, submitted_at, submitted_by, late, gross, returns, cashier, online, online_card)
SELECT id, store_id, business_date, shift, data, net, delivery, app, pos_card, terminal, cash, expected_cash,
  cash_diff, card_diff, submitted_at, submitted_by, late, gross, returns, cashier, online, online_card FROM submissions;
DROP TABLE submissions;
ALTER TABLE submissions_v RENAME TO submissions;
CREATE UNIQUE INDEX submissions_current ON submissions (store_id, business_date, shift) WHERE current = 1;
CREATE INDEX submissions_date ON submissions (business_date);
CREATE INDEX submissions_store_date ON submissions (store_id, business_date);
