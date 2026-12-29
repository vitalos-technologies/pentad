-- Migration 0009: the splits and stock dividends a provider lists for a share (DAT-013), as they were heard.
-- A holding is corrected by these rows, so none is ever changed. A row with no rates says that the split was taken off the list
-- before its day came. `new_rate` shares are held after for each `old_rate` before: 3 and 2 for a 3-for-2 split,
-- 1.05 and 1 for a stock dividend of 5%. Two figures,
-- because one third cannot be written as a decimal.
CREATE TABLE listed_splits (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('forward_split','reverse_split','unit_split','stock_dividend')),
  ex_date TEXT NOT NULL, new_rate TEXT, old_rate TEXT, raw_id TEXT, fetched_at TEXT NOT NULL,
  CHECK ((new_rate IS NULL) = (old_rate IS NULL)), UNIQUE (symbol, kind, ex_date, fetched_at)
);
CREATE TRIGGER listed_splits_no_update BEFORE UPDATE ON listed_splits BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_splits'); END;
CREATE TRIGGER listed_splits_no_delete BEFORE DELETE ON listed_splits BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_splits'); END;
CREATE TRIGGER listed_splits_no_replace BEFORE INSERT ON listed_splits WHEN EXISTS (SELECT 1 FROM listed_splits WHERE rowid = NEW.rowid OR id = NEW.id OR (symbol = NEW.symbol AND kind = NEW.kind AND ex_date = NEW.ex_date AND fetched_at = NEW.fetched_at)) BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_splits'); END;
CREATE TRIGGER listed_splits_rowid AFTER INSERT ON listed_splits WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_splits'); END;
