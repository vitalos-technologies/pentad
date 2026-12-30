-- Migration 0004.

-- Each name's own price step, as decimal text beside qty_step. Coins need it: rounding to $0.01 breaks a stop on a coin
-- worth a few cents. Null means the share rule in config/trading.json.
ALTER TABLE universe_members ADD COLUMN price_step TEXT;

-- One row for each London day on which an account reached the daily loss limit (docs/33-risk-gate.md). Journal.
CREATE TABLE loss_days (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, london_date TEXT NOT NULL, breached_at TEXT NOT NULL,
  baseline_cents INTEGER NOT NULL, net_flows_cents INTEGER NOT NULL, value_cents INTEGER NOT NULL,
  UNIQUE (account_id, london_date)
);
CREATE TRIGGER loss_days_no_update BEFORE UPDATE ON loss_days BEGIN SELECT RAISE(ABORT, 'journal is immutable: loss_days'); END;
CREATE TRIGGER loss_days_no_delete BEFORE DELETE ON loss_days BEGIN SELECT RAISE(ABORT, 'journal is immutable: loss_days'); END;
CREATE TRIGGER loss_days_no_replace BEFORE INSERT ON loss_days WHEN EXISTS (SELECT 1 FROM loss_days WHERE rowid = NEW.rowid OR id = NEW.id OR (account_id = NEW.account_id AND london_date = NEW.london_date)) BEGIN SELECT RAISE(ABORT, 'journal is immutable: loss_days'); END;
CREATE TRIGGER loss_days_rowid AFTER INSERT ON loss_days WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: loss_days'); END;

-- The Owner ends a proposal once, and a proposal sends one order at most, to enter or to leave. The guards of migration 0003 do not
-- know these keys, so each has its own beside it.
CREATE UNIQUE INDEX one_end ON proposal_events(proposal_id) WHERE status IN ('confirmed','skipped','expired');
CREATE TRIGGER proposal_events_one_end BEFORE INSERT ON proposal_events WHEN NEW.status IN ('confirmed','skipped','expired') AND EXISTS (SELECT 1 FROM proposal_events WHERE proposal_id = NEW.proposal_id AND status IN ('confirmed','skipped','expired')) BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposal_events'); END;
CREATE UNIQUE INDEX one_order ON orders(proposal_id) WHERE purpose IN ('entry','exit');
CREATE TRIGGER orders_one_order BEFORE INSERT ON orders WHEN NEW.purpose IN ('entry','exit') AND EXISTS (SELECT 1 FROM orders WHERE proposal_id = NEW.proposal_id AND purpose IN ('entry','exit')) BEGIN SELECT RAISE(ABORT, 'journal is immutable: orders'); END;

-- No order without the Owner's yes, held by the database itself (RSK-002). An order to enter or to leave needs its own
-- proposal: the same account, name and side, for no more than was proposed, not blocked by the risk gate, confirmed, and
-- not closed since. Quantities are decimal text, compared as numbers here and nowhere else.
CREATE TRIGGER orders_approved BEFORE INSERT ON orders WHEN NEW.purpose IN ('entry','exit') AND NOT EXISTS (
  SELECT 1 FROM proposals p WHERE p.id = NEW.proposal_id AND p.account_id = NEW.account_id AND p.symbol = NEW.symbol AND p.initial_status = 'awaiting_approval'
    AND p.side = NEW.side AND CAST(NEW.qty AS REAL) <= CAST(p.qty AS REAL)
    AND EXISTS (SELECT 1 FROM proposal_events e WHERE e.proposal_id = p.id AND e.status = 'confirmed')
    AND NOT EXISTS (SELECT 1 FROM proposal_events e WHERE e.proposal_id = p.id AND e.status = 'closed')
) BEGIN SELECT RAISE(ABORT, 'order refused: no confirmed proposal'); END;
-- To enter is to buy; to leave, or to stop, is to sell. An order made in Alpaca's own app (`external`) can be either.
CREATE TRIGGER orders_side BEFORE INSERT ON orders WHEN (NEW.purpose = 'entry' AND NEW.side <> 'buy') OR (NEW.purpose IN ('exit','stop') AND NEW.side <> 'sell')
BEGIN SELECT RAISE(ABORT, 'order refused: the side does not fit the purpose'); END;
-- No yes to a proposal that does not exist, that the risk gate blocked, that is closed, or whose last word is a failed
-- check: that one needs a new approval first.
CREATE TRIGGER proposal_events_confirmable BEFORE INSERT ON proposal_events WHEN NEW.status = 'confirmed' AND NOT EXISTS (
  SELECT 1 FROM proposals p WHERE p.id = NEW.proposal_id AND p.initial_status = 'awaiting_approval'
    AND NOT EXISTS (SELECT 1 FROM proposal_events e WHERE e.proposal_id = p.id AND e.status = 'closed')
    AND COALESCE((SELECT e.status FROM proposal_events e WHERE e.proposal_id = p.id ORDER BY e.rowid DESC LIMIT 1), '') NOT IN ('failed_recheck','blocked')
) BEGIN SELECT RAISE(ABORT, 'confirmation refused: this proposal cannot be confirmed'); END;

-- The state now (DBS-005). The newest event is the one written last, by rowid: two can share a millisecond, and journal
-- rows are never removed. An end wins over anything written after it by mistake; `closed` follows a confirmed proposal.
CREATE VIEW v_proposal_status AS
SELECT p.id AS proposal_id, p.account_id, p.symbol, COALESCE(e.status, p.initial_status) AS status, e.note, COALESCE(e.created_at, p.created_at) AS since
FROM proposals p LEFT JOIN proposal_events e
  ON e.rowid = (SELECT x.rowid FROM proposal_events x WHERE x.proposal_id = p.id
    ORDER BY CASE WHEN x.status = 'closed' THEN 2 WHEN x.status IN ('confirmed','skipped','expired') THEN 1 ELSE 0 END DESC, x.rowid DESC LIMIT 1);

-- An order with no event yet has a null status: it is written, and the broker has not been heard from. `filled` stands
-- above every other end. What was filled comes from the newest event that says so, whatever the status: an order cancelled
-- half way still holds what it bought, and that needs its stop.
CREATE VIEW v_order_status AS
SELECT o.id AS order_id, o.account_id, o.proposal_id, o.symbol, e.status, e.broker_order_id, f.filled_qty, f.avg_fill_price, e.note, e.created_at AS since
FROM orders o
LEFT JOIN order_events e ON e.rowid = (SELECT x.rowid FROM order_events x WHERE x.order_id = o.id
  ORDER BY CASE WHEN x.status = 'filled' THEN 2 WHEN x.status IN ('cancelled','rejected','expired') THEN 1 ELSE 0 END DESC, x.rowid DESC LIMIT 1)
LEFT JOIN order_events f ON f.rowid = (SELECT MAX(x.rowid) FROM order_events x WHERE x.order_id = o.id AND x.filled_qty IS NOT NULL);

-- One row for each account that has ever used the switch. No row means it was never turned on.
CREATE VIEW v_switch_state AS
SELECT s.account_id, s.state, s.cause, s.detail, s.created_at AS since
FROM switch_events s
WHERE s.rowid = (SELECT MAX(x.rowid) FROM switch_events x WHERE x.account_id = s.account_id);

-- A corrected news item is stored as a new row, so the time it was fetched joins the key. Provider data, not journal.
CREATE TABLE news_items_new (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, provider_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'news',
  headline TEXT NOT NULL, summary TEXT, source TEXT, author TEXT, url TEXT NOT NULL, image_url TEXT,
  published_at TEXT NOT NULL, headline_key TEXT NOT NULL, raw_id TEXT, fetched_at TEXT NOT NULL,
  UNIQUE (provider, provider_id, fetched_at)
);
INSERT INTO news_items_new SELECT id, provider, provider_id, kind, headline, summary, source, author, url, image_url, published_at, headline_key, raw_id, fetched_at FROM news_items;
DROP TABLE news_items;
ALTER TABLE news_items_new RENAME TO news_items;
CREATE INDEX idx_news_published ON news_items(published_at);
