-- Migration 0018: the item numbers of an 8-K, and when a provider's list was last read whole (ADR-024, DAT-035).
-- The code before: it names the columns it writes and reads, so it neither fills nor misses the new one, and it does not know the new table.

-- As SEC gives them: '4.02,9.01'. Null for a form that has none, for an 8-K whose numbers could not be read, and for rows from before.
ALTER TABLE sec_filings ADD COLUMN items TEXT;

-- One row for each list that was read whole, also when nothing in it was new. A read that failed leaves none: so "nothing was found" and
-- "it was not read" are told apart. `symbol` is null for a list about everybody. `files` is the form in which a company tells of an
-- event: '8-K', or '6-K' for a foreign one that files no 8-K, and null when the list does not say.
CREATE TABLE list_reads (
  id TEXT PRIMARY KEY, list TEXT NOT NULL CHECK (list IN ('filings','halts')), symbol TEXT, files TEXT CHECK (files IN ('8-K','6-K')),
  raw_id TEXT, fetched_at TEXT NOT NULL, CHECK ((symbol IS NOT NULL) = (list = 'filings')), CHECK (files IS NULL OR list = 'filings')
);
CREATE INDEX idx_list_reads ON list_reads(list, symbol, fetched_at);
CREATE TRIGGER list_reads_no_update BEFORE UPDATE ON list_reads BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads'); END;
CREATE TRIGGER list_reads_no_delete BEFORE DELETE ON list_reads BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads'); END;
CREATE TRIGGER list_reads_no_replace BEFORE INSERT ON list_reads WHEN EXISTS (SELECT 1 FROM list_reads WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM list_reads WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads has a row with this UNIQUE key'); END;
CREATE TRIGGER list_reads_rowid AFTER INSERT ON list_reads WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: list_reads'); END;
