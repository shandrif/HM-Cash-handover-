-- A test store is kept out of every real figure: the overview shows it only when asked for on its own.
ALTER TABLE stores ADD COLUMN test INTEGER NOT NULL DEFAULT 0;
