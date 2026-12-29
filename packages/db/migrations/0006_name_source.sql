-- Migration 0006: where a member's name came from: 'alpaca', 'finnhub' or 'symbol'. Finnhub's data is not to reach the model
-- before Finnhub has agreed (docs/reports/provider-terms.md), and a name stands on every fact sheet. Null means not known,
-- and is treated like 'finnhub'.
ALTER TABLE universe_members ADD COLUMN name_source TEXT CHECK (name_source IN ('alpaca','finnhub','symbol'));
