-- Migration 0016: what the broker's round last read of a coin's crumb: our quote with its own time, and the coin's smallest
-- quantity. A working table like broker_rounds, one row a coin and account, changed by every round that finds a crumb. It stands in when a
-- call fails (RSK-030), and nothing else reads it: every price that is kept as data is in bars_daily.
CREATE TABLE coin_quotes (account_id TEXT NOT NULL, symbol TEXT NOT NULL, price TEXT NOT NULL, price_at TEXT NOT NULL, min_qty TEXT NOT NULL, PRIMARY KEY (account_id, symbol));
