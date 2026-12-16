-- Manual card payments taken on the online POS when it was used for dine-in orders: these count as sales
ALTER TABLE submissions ADD COLUMN online_card REAL NOT NULL DEFAULT 0;
