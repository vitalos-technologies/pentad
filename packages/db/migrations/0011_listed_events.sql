-- Migration 0011: cash dividends, spin-offs and mergers a provider lists for a share (DAT-013), as they were heard. The
-- portfolio's line counts the dividends and marks the rest, so no row is ever changed. The newest row of an event says how it
-- stands: `listed` 0 is one that was taken off the list before its day came. `amount` is a dividend's cash for each share, in
-- `currency`; no currency means that the provider gave none, which it does for US dollars and for what it does not know.
CREATE TABLE listed_events (
  id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, symbol TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cash_dividend','spin_off','cash_merger','stock_merger','stock_and_cash_merger')),
  ex_date TEXT NOT NULL, amount TEXT, currency TEXT, listed INTEGER NOT NULL CHECK (listed IN (0, 1)), raw_id TEXT, fetched_at TEXT NOT NULL,
  CHECK ((amount IS NOT NULL) = (kind = 'cash_dividend' AND listed = 1)), UNIQUE (provider_id, fetched_at)
);
CREATE INDEX idx_listed_events_symbol ON listed_events(symbol, ex_date);
CREATE TRIGGER listed_events_no_update BEFORE UPDATE ON listed_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_events'); END;
CREATE TRIGGER listed_events_no_delete BEFORE DELETE ON listed_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_events'); END;
CREATE TRIGGER listed_events_no_replace BEFORE INSERT ON listed_events WHEN EXISTS (SELECT 1 FROM listed_events WHERE rowid = NEW.rowid OR id = NEW.id OR (provider_id = NEW.provider_id AND fetched_at = NEW.fetched_at)) BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_events'); END;
CREATE TRIGGER listed_events_rowid AFTER INSERT ON listed_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: listed_events'); END;
