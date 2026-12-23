-- Employee drinks: rung up on the till and inside the X/Z report's Total Sale, but nobody pays for them.
-- Kept apart from returns. Only stores with the option on are asked for it.
ALTER TABLE stores ADD COLUMN employee_drinks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN employee_drinks REAL NOT NULL DEFAULT 0;
