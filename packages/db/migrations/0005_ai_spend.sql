-- Migration 0005: what the models may still cost today (AGT-006, OPS-040).

-- One row for each call, written before it is made with the most it can cost. It gets its real cost once, when the answer
-- is in. A row that never does counts at its worst for that day. An ordinary table: the record of calls is `agent_calls`.
CREATE TABLE ai_spend (
  id TEXT PRIMARY KEY, london_date TEXT NOT NULL, model TEXT NOT NULL,
  reserved_micro INTEGER NOT NULL CHECK (typeof(reserved_micro) = 'integer' AND reserved_micro >= 0),
  settled_micro INTEGER CHECK (settled_micro IS NULL OR (typeof(settled_micro) = 'integer' AND settled_micro >= 0)),
  created_at TEXT NOT NULL, settled_at TEXT
);
CREATE INDEX idx_ai_spend_day ON ai_spend(london_date);
CREATE TRIGGER ai_spend_settled_once BEFORE UPDATE OF settled_micro ON ai_spend WHEN OLD.settled_micro IS NOT NULL BEGIN SELECT RAISE(ABORT, 'ai_spend is settled once'); END;
