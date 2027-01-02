-- Migration 0025: the three limits the Owner can change in the app (ADR-033, APP-289), and room for the limits an evening ran under.
-- The code before: it knows neither. Nothing that proposes, checks or buys reads them yet: the limits of config/trading.json stay in force.

-- One row for each change, in a chain for each limit: `from_value` is what the row before left, and the first one begins at the value of
-- config/trading.json on this day. In basis points, and in millionths of a dollar for the AI budget. The ends and the steps are those of ADR-033.
-- `lower` needs no proof. `raise` needs the passkey's, and counts no sooner than `counts_from`, which is stored and never worked out again. `fell_away`
-- ends a raise that never counted and leaves what was before it. That row is the record and not the lock: whoever reads the limits looks for a stop and for
-- the daily loss limit himself (limitsAt in packages/core/src/limits.ts).
-- Paper and live each have chains of their own: what was changed on paper never counts for live, which begins at the file's values.
-- Held by code and not here: no raise on a day on which the daily loss limit was reached, because a day is one of London's.
CREATE TABLE limit_changes (
  id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('paper','live')), name TEXT NOT NULL CHECK (name IN ('max_position','daily_loss','ai_budget')),
  kind TEXT NOT NULL CHECK (kind IN ('lower','raise','fell_away')),
  from_value INTEGER NOT NULL CHECK (typeof(from_value) = 'integer'), to_value INTEGER NOT NULL CHECK (typeof(to_value) = 'integer'),
  counts_from TEXT NOT NULL CHECK (counts_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*Z' AND julianday(counts_from) IS NOT NULL),
  use_id TEXT, raise_id TEXT UNIQUE, cause TEXT CHECK (cause IN ('stopped','loss_limit','lowered','replaced','taken_back')),
  created_at TEXT NOT NULL CHECK (created_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*Z' AND julianday(created_at) IS NOT NULL),
  CHECK (CASE name WHEN 'max_position' THEN to_value BETWEEN 200 AND 2000 AND to_value % 100 = 0 WHEN 'daily_loss' THEN to_value BETWEEN 50 AND 500 AND to_value % 50 = 0
    ELSE to_value BETWEEN 1000000 AND 15000000 AND to_value % 1000000 = 0 END),
  CHECK (CASE kind WHEN 'raise' THEN to_value > from_value ELSE to_value < from_value END),
  CHECK ((kind = 'raise') = (use_id IS NOT NULL)), CHECK ((kind = 'fell_away') = (raise_id IS NOT NULL)), CHECK ((kind = 'fell_away') = (cause IS NOT NULL)),
  CHECK (kind = 'raise' OR counts_from = created_at), CHECK (kind <> 'raise' OR julianday(counts_from) - julianday(created_at) >= 0.49999),
  UNIQUE (use_id, name)
);
CREATE INDEX idx_limit_changes ON limit_changes(account_id, mode, name);
CREATE TRIGGER limit_changes_no_update BEFORE UPDATE ON limit_changes BEGIN SELECT RAISE(ABORT, 'journal is immutable: limit_changes'); END;
CREATE TRIGGER limit_changes_no_delete BEFORE DELETE ON limit_changes BEGIN SELECT RAISE(ABORT, 'journal is immutable: limit_changes'); END;
CREATE TRIGGER limit_changes_no_replace BEFORE INSERT ON limit_changes WHEN EXISTS (SELECT 1 FROM limit_changes WHERE rowid = NEW.rowid OR id = NEW.id OR raise_id = NEW.raise_id OR (use_id = NEW.use_id AND name = NEW.name)) BEGIN SELECT RAISE(ABORT, 'journal is immutable: limit_changes'); END;
CREATE TRIGGER limit_changes_rowid AFTER INSERT ON limit_changes WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: limit_changes'); END;

-- The chain. Without it a "lowering" from a made-up value could raise a limit with no proof.
CREATE TRIGGER limit_changes_chain BEFORE INSERT ON limit_changes
WHEN NOT EXISTS (SELECT 1 FROM limit_changes WHERE rowid = NEW.rowid OR id = NEW.id OR raise_id = NEW.raise_id OR (use_id = NEW.use_id AND name = NEW.name))
  AND NEW.name IN ('max_position','daily_loss','ai_budget') AND NEW.from_value IS NOT COALESCE((SELECT to_value FROM limit_changes WHERE account_id = NEW.account_id AND mode = NEW.mode AND name = NEW.name ORDER BY rowid DESC LIMIT 1),
    CASE NEW.name WHEN 'max_position' THEN 1000 WHEN 'daily_loss' THEN 200 WHEN 'ai_budget' THEN 6000000 END)
BEGIN SELECT RAISE(ABORT, 'limit refused: it does not begin at the value before'); END;
-- No row is older than the one before it, or a raise could be dated back past its 12 hours.
CREATE TRIGGER limit_changes_forward BEFORE INSERT ON limit_changes
WHEN julianday(NEW.created_at) < (SELECT julianday(created_at) FROM limit_changes WHERE account_id = NEW.account_id AND mode = NEW.mode AND name = NEW.name ORDER BY rowid DESC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM limit_changes WHERE rowid = NEW.rowid OR id = NEW.id OR raise_id = NEW.raise_id OR (use_id = NEW.use_id AND name = NEW.name))
BEGIN SELECT RAISE(ABORT, 'limit refused: older than the change before'); END;
-- After a raise that waits, or that a stop or the loss limit met before it counted, nothing but its end may follow: every change begins at a value that counts.
CREATE TRIGGER limit_changes_waiting BEFORE INSERT ON limit_changes
WHEN NEW.kind <> 'fell_away' AND EXISTS (SELECT 1 FROM limit_changes l WHERE l.rowid = (SELECT MAX(rowid) FROM limit_changes WHERE account_id = NEW.account_id AND mode = NEW.mode AND name = NEW.name)
  AND l.kind = 'raise' AND (julianday(l.counts_from) > julianday(NEW.created_at) OR (
    EXISTS (SELECT 1 FROM switch_events s WHERE s.account_id = l.account_id AND s.state = 'on' AND julianday(s.created_at) >= julianday(l.created_at) AND julianday(s.created_at) < julianday(l.counts_from))
    OR EXISTS (SELECT 1 FROM loss_days d WHERE d.account_id = l.account_id AND julianday(d.breached_at) >= julianday(l.created_at) AND julianday(d.breached_at) < julianday(l.counts_from)))))
BEGIN SELECT RAISE(ABORT, 'limit refused: a raise still waits'); END;
-- Only the newest row can fall away, when it is a raise that never counted, and back to where it began.
CREATE TRIGGER limit_changes_falls BEFORE INSERT ON limit_changes
WHEN NEW.kind = 'fell_away' AND NOT EXISTS (SELECT 1 FROM limit_changes WHERE rowid = NEW.rowid OR id = NEW.id OR raise_id = NEW.raise_id)
  AND NOT EXISTS (SELECT 1 FROM limit_changes l WHERE l.id = NEW.raise_id AND l.kind = 'raise' AND l.to_value = NEW.from_value AND l.from_value = NEW.to_value
    AND l.rowid = (SELECT MAX(rowid) FROM limit_changes WHERE account_id = NEW.account_id AND mode = NEW.mode AND name = NEW.name)
    AND (julianday(l.counts_from) > julianday(NEW.created_at) OR (
    EXISTS (SELECT 1 FROM switch_events s WHERE s.account_id = l.account_id AND s.state = 'on' AND julianday(s.created_at) >= julianday(l.created_at) AND julianday(s.created_at) < julianday(l.counts_from))
    OR EXISTS (SELECT 1 FROM loss_days d WHERE d.account_id = l.account_id AND julianday(d.breached_at) >= julianday(l.created_at) AND julianday(d.breached_at) < julianday(l.counts_from)))))
BEGIN SELECT RAISE(ABORT, 'limit refused: not a raise that waits'); END;
-- The main rule: a raise needs the Owner's passkey for exactly this limit and these two values, used in the same write. The question is one of the kind
-- "accept" (0012), and what it was about stands in it as plain text: "limits|max_position:1000:1200|". The figures of an account are a hash and never begin so.
CREATE TRIGGER limit_changes_proved BEFORE INSERT ON limit_changes
WHEN NEW.kind = 'raise' AND NOT EXISTS (SELECT 1 FROM limit_changes WHERE rowid = NEW.rowid OR id = NEW.id OR (use_id = NEW.use_id AND name = NEW.name)) AND NOT EXISTS (
  SELECT 1 FROM passkey_uses u JOIN passkey_questions q ON q.id = u.challenge_id
  WHERE u.id = NEW.use_id AND u.created_at = NEW.created_at AND julianday(u.created_at) >= julianday(q.created_at) AND q.account_id = NEW.account_id AND q.mode = NEW.mode AND q.purpose = 'accept'
    AND substr(q.terms_hash, 1, 7) = 'limits|' AND instr(q.terms_hash, '|' || NEW.name || ':' || NEW.from_value || ':' || NEW.to_value || '|') > 0
) BEGIN SELECT RAISE(ABORT, 'limit refused: no passkey proof for this raise'); END;
-- No raise while trading is stopped, in paper or live.
CREATE TRIGGER limit_changes_stopped BEFORE INSERT ON limit_changes
WHEN NEW.kind = 'raise' AND (SELECT state FROM switch_events WHERE account_id = NEW.account_id ORDER BY rowid DESC LIMIT 1) = 'on'
BEGIN SELECT RAISE(ABORT, 'limit refused: trading is stopped'); END;

-- The limits an evening ran under, for the evenings that read them from here. Null means those of config/trading.json, as in every row so far; it has no
-- default, because a journal row's seal counts each column that holds something.
ALTER TABLE runs ADD COLUMN limits_json TEXT CHECK (limits_json IS NULL OR json_type(limits_json) = 'object');
