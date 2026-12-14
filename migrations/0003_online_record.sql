-- Online sales are kept as a record only; pos_card and card_diff are no longer used (written as 0)
ALTER TABLE submissions ADD COLUMN online REAL NOT NULL DEFAULT 0;
