-- Migration 0022: the watch on a name that is held, which tells of a big move in one day (APP-260). Ordinary rows; no journal table is touched.
-- The code before: it does not know this table, so nothing is written to it and nothing is told.

-- One row for each time a name is held: made when it is, `off` when the Owner turned it off, `ended` when nothing of it is held any more. So a
-- name that was turned off stays off until it has been sold and is bought anew. A share's move is from its last close, which is stored already.
-- A coin's day is London's, and no close is stored for that: `from_price` is its price at the first look after midnight of `from_day`. `told_at` and `told_bps`: when it last told, and how far the price had moved, in basis points.
CREATE TABLE move_watches (
  id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, symbol TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'on' CHECK (status IN ('on','off','ended')),
  created_at TEXT NOT NULL, changed_at TEXT NOT NULL, from_day TEXT, from_price TEXT, told_at TEXT, told_bps INTEGER,
  CHECK ((from_day IS NULL) = (from_price IS NULL)), CHECK ((told_at IS NULL) = (told_bps IS NULL)),
  CHECK (told_bps IS NULL OR typeof(told_bps) = 'integer')
);
CREATE UNIQUE INDEX one_move_watch ON move_watches(account_id, symbol) WHERE status <> 'ended';
