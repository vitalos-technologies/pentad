-- Migration 0013: what the push sender and the price checks have to remember (docs/62). Ordinary rows; no journal table is touched.
-- The code before: it never names the new columns, and the one with a rule has a default that keeps it, so its inserts still run.
-- The price an alert was last compared with: it fires on a crossing, not on lying beyond its target (ALR-006).
ALTER TABLE price_alerts ADD COLUMN last_price TEXT;
ALTER TABLE price_alerts ADD COLUMN last_price_at TEXT;
-- `silent`: shown in the app only. `seen_at`: the Owner had the app open after it came, so a safety notice stops repeating (ALR-009).
ALTER TABLE notifications ADD COLUMN silent INTEGER NOT NULL DEFAULT 0 CHECK (silent IN (0, 1));
ALTER TABLE notifications ADD COLUMN seen_at TEXT;
CREATE INDEX idx_notifications_unseen ON notifications(account_id) WHERE kind = 'safety' AND seen_at IS NULL;
-- One row for each notice and device: how often it was tried since the last time it went through, and when that was.
CREATE TABLE push_deliveries (
  notification_id TEXT NOT NULL, subscription_id TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, tried_at TEXT NOT NULL, ok_at TEXT,
  PRIMARY KEY (notification_id, subscription_id)
);
