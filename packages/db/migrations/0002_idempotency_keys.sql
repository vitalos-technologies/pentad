-- Migration 0002: the first answer to every change, so that repeating a change returns it (API-002).
-- `status` and `response` are null while the change is being made. Ordinary rows, not journal.
CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY, route TEXT NOT NULL, body_hash TEXT NOT NULL, status INTEGER, response TEXT, created_at TEXT NOT NULL
);
