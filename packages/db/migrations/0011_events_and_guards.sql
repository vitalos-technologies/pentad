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

-- What came from a provider is kept as it came, so that a result can be worked out again later (DBS-003). No row is changed or
-- removed, and one that clashes with a row already there is refused, REPLACE and OR IGNORE included, as in the journal. A step
-- that may run twice asks first whether the row is there. One change is part of the plan: a universe that ends gets its last
-- day, once.
CREATE TRIGGER universe_members_no_update BEFORE UPDATE OF id, universe_version, symbol, name, asset_class, grp, sector, country, exchange, market_cap_usd, rank, qty_step, fractionable, valid_from, price_step, name_source ON universe_members BEGIN SELECT RAISE(ABORT, 'provider data is kept: universe_members'); END;
CREATE TRIGGER universe_members_ends_once BEFORE UPDATE OF valid_to ON universe_members WHEN OLD.valid_to IS NOT NULL OR NEW.valid_to IS NULL BEGIN SELECT RAISE(ABORT, 'provider data is kept: universe_members'); END;
CREATE TRIGGER universe_members_no_delete BEFORE DELETE ON universe_members BEGIN SELECT RAISE(ABORT, 'provider data is kept: universe_members'); END;
CREATE TRIGGER universe_members_no_replace BEFORE INSERT ON universe_members WHEN EXISTS (SELECT 1 FROM universe_members WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM universe_members WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: universe_members has a row with this UNIQUE key'); END;
CREATE TRIGGER universe_members_rowid AFTER INSERT ON universe_members WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: universe_members'); END;
CREATE TRIGGER raw_fetches_no_update BEFORE UPDATE ON raw_fetches BEGIN SELECT RAISE(ABORT, 'provider data is kept: raw_fetches'); END;
CREATE TRIGGER raw_fetches_no_delete BEFORE DELETE ON raw_fetches BEGIN SELECT RAISE(ABORT, 'provider data is kept: raw_fetches'); END;
CREATE TRIGGER raw_fetches_no_replace BEFORE INSERT ON raw_fetches WHEN EXISTS (SELECT 1 FROM raw_fetches WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM raw_fetches WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: raw_fetches has a row with this UNIQUE key'); END;
CREATE TRIGGER raw_fetches_rowid AFTER INSERT ON raw_fetches WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: raw_fetches'); END;
CREATE TRIGGER bars_daily_no_update BEFORE UPDATE ON bars_daily BEGIN SELECT RAISE(ABORT, 'provider data is kept: bars_daily'); END;
CREATE TRIGGER bars_daily_no_delete BEFORE DELETE ON bars_daily BEGIN SELECT RAISE(ABORT, 'provider data is kept: bars_daily'); END;
CREATE TRIGGER bars_daily_no_replace BEFORE INSERT ON bars_daily WHEN EXISTS (SELECT 1 FROM bars_daily WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM bars_daily WHERE symbol = NEW.symbol AND session_date = NEW.session_date AND fetched_at = NEW.fetched_at) BEGIN SELECT RAISE(ABORT, 'provider data is kept: bars_daily has a row with this UNIQUE key'); END;
CREATE TRIGGER bars_daily_rowid AFTER INSERT ON bars_daily WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: bars_daily'); END;
CREATE TRIGGER news_items_no_update BEFORE UPDATE ON news_items BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_items'); END;
CREATE TRIGGER news_items_no_delete BEFORE DELETE ON news_items BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_items'); END;
CREATE TRIGGER news_items_no_replace BEFORE INSERT ON news_items WHEN EXISTS (SELECT 1 FROM news_items WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM news_items WHERE id = NEW.id) OR EXISTS (SELECT 1 FROM news_items WHERE provider = NEW.provider AND provider_id = NEW.provider_id AND fetched_at = NEW.fetched_at) BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_items has a row with this UNIQUE key'); END;
CREATE TRIGGER news_items_rowid AFTER INSERT ON news_items WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_items'); END;
CREATE TRIGGER news_symbols_no_update BEFORE UPDATE ON news_symbols BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_symbols'); END;
CREATE TRIGGER news_symbols_no_delete BEFORE DELETE ON news_symbols BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_symbols'); END;
CREATE TRIGGER news_symbols_no_replace BEFORE INSERT ON news_symbols WHEN EXISTS (SELECT 1 FROM news_symbols WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM news_symbols WHERE news_id = NEW.news_id AND symbol = NEW.symbol) BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_symbols has a row with this UNIQUE key'); END;
CREATE TRIGGER news_symbols_rowid AFTER INSERT ON news_symbols WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: news_symbols'); END;
CREATE TRIGGER sec_filings_no_update BEFORE UPDATE ON sec_filings BEGIN SELECT RAISE(ABORT, 'provider data is kept: sec_filings'); END;
CREATE TRIGGER sec_filings_no_delete BEFORE DELETE ON sec_filings BEGIN SELECT RAISE(ABORT, 'provider data is kept: sec_filings'); END;
CREATE TRIGGER sec_filings_no_replace BEFORE INSERT ON sec_filings WHEN EXISTS (SELECT 1 FROM sec_filings WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM sec_filings WHERE accession = NEW.accession) OR EXISTS (SELECT 1 FROM sec_filings WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: sec_filings has a row with this UNIQUE key'); END;
CREATE TRIGGER sec_filings_rowid AFTER INSERT ON sec_filings WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: sec_filings'); END;
CREATE TRIGGER company_facts_no_update BEFORE UPDATE ON company_facts BEGIN SELECT RAISE(ABORT, 'provider data is kept: company_facts'); END;
CREATE TRIGGER company_facts_no_delete BEFORE DELETE ON company_facts BEGIN SELECT RAISE(ABORT, 'provider data is kept: company_facts'); END;
CREATE TRIGGER company_facts_no_replace BEFORE INSERT ON company_facts WHEN EXISTS (SELECT 1 FROM company_facts WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM company_facts WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: company_facts has a row with this UNIQUE key'); END;
CREATE TRIGGER company_facts_rowid AFTER INSERT ON company_facts WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: company_facts'); END;
CREATE TRIGGER earnings_events_no_update BEFORE UPDATE ON earnings_events BEGIN SELECT RAISE(ABORT, 'provider data is kept: earnings_events'); END;
CREATE TRIGGER earnings_events_no_delete BEFORE DELETE ON earnings_events BEGIN SELECT RAISE(ABORT, 'provider data is kept: earnings_events'); END;
CREATE TRIGGER earnings_events_no_replace BEFORE INSERT ON earnings_events WHEN EXISTS (SELECT 1 FROM earnings_events WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM earnings_events WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: earnings_events has a row with this UNIQUE key'); END;
CREATE TRIGGER earnings_events_rowid AFTER INSERT ON earnings_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: earnings_events'); END;
CREATE TRIGGER analyst_recs_no_update BEFORE UPDATE ON analyst_recs BEGIN SELECT RAISE(ABORT, 'provider data is kept: analyst_recs'); END;
CREATE TRIGGER analyst_recs_no_delete BEFORE DELETE ON analyst_recs BEGIN SELECT RAISE(ABORT, 'provider data is kept: analyst_recs'); END;
CREATE TRIGGER analyst_recs_no_replace BEFORE INSERT ON analyst_recs WHEN EXISTS (SELECT 1 FROM analyst_recs WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM analyst_recs WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: analyst_recs has a row with this UNIQUE key'); END;
CREATE TRIGGER analyst_recs_rowid AFTER INSERT ON analyst_recs WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: analyst_recs'); END;
CREATE TRIGGER economic_events_no_update BEFORE UPDATE ON economic_events BEGIN SELECT RAISE(ABORT, 'provider data is kept: economic_events'); END;
CREATE TRIGGER economic_events_no_delete BEFORE DELETE ON economic_events BEGIN SELECT RAISE(ABORT, 'provider data is kept: economic_events'); END;
CREATE TRIGGER economic_events_no_replace BEFORE INSERT ON economic_events WHEN EXISTS (SELECT 1 FROM economic_events WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM economic_events WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: economic_events has a row with this UNIQUE key'); END;
CREATE TRIGGER economic_events_rowid AFTER INSERT ON economic_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: economic_events'); END;
CREATE TRIGGER coin_stats_no_update BEFORE UPDATE ON coin_stats BEGIN SELECT RAISE(ABORT, 'provider data is kept: coin_stats'); END;
CREATE TRIGGER coin_stats_no_delete BEFORE DELETE ON coin_stats BEGIN SELECT RAISE(ABORT, 'provider data is kept: coin_stats'); END;
CREATE TRIGGER coin_stats_no_replace BEFORE INSERT ON coin_stats WHEN EXISTS (SELECT 1 FROM coin_stats WHERE rowid = NEW.rowid) OR EXISTS (SELECT 1 FROM coin_stats WHERE id = NEW.id) BEGIN SELECT RAISE(ABORT, 'provider data is kept: coin_stats has a row with this UNIQUE key'); END;
CREATE TRIGGER coin_stats_rowid AFTER INSERT ON coin_stats WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'provider data is kept: coin_stats'); END;
