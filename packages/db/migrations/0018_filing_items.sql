-- Migration 0018: the item numbers of an 8-K, and when a provider's list was last read whole (ADR-024, DAT-035).
-- The code before: it names the columns it writes and reads, so it neither fills nor misses the new one, and it does not know the new table.

-- As SEC gives them: '4.02,9.01'. Every 8-K has at least one, so null on an 8-K always means "not read", never "nothing happened"; on any other
-- form it means that the form has none. SEC sends an empty text for those, and an empty text is refused here: it would look like an answer.
ALTER TABLE sec_filings ADD COLUMN items TEXT CHECK (items IS NULL OR (form IN ('8-K','8-K/A') AND items GLOB '[0-9]*' AND items NOT GLOB '*[^0-9.,]*'));

-- One row for each list that was read whole, also when nothing in it was new. A read that failed leaves none: so "nothing was found" and
-- "it was not read" are told apart. `symbol` is null for a list about everybody. `files` is the form in which a company tells of an
-- event: '8-K', or '6-K' for a foreign one that files no 8-K, and null when the list does not say. Nothing writes 'halts' (ADR-024): it is
-- allowed only because SQLite can't widen a check later.
CREATE TABLE list_reads (
  id TEXT PRIMARY KEY, list TEXT NOT NULL CHECK (list IN ('filings','halts')), symbol TEXT, files TEXT CHECK (files IN ('8-K','6-K')),
  raw_id TEXT, fetched_at TEXT NOT NULL, CHECK ((symbol IS NOT NULL) = (list = 'filings')), CHECK (files IS NULL OR list = 'filings')
);
CREATE INDEX idx_list_reads ON list_reads(list, symbol, fetched_at);
CREATE TRIGGER list_reads_no_update BEFORE UPDATE ON list_reads BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads'); END;
CREATE TRIGGER list_reads_no_delete BEFORE DELETE ON list_reads BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads'); END;
CREATE TRIGGER list_reads_no_replace BEFORE INSERT ON list_reads WHEN EXISTS (SELECT 1 FROM list_reads WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM list_reads WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads has a row with this UNIQUE key'); END;
CREATE TRIGGER list_reads_rowid AFTER INSERT ON list_reads WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads'); END;
