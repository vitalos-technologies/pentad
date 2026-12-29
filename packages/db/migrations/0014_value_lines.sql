-- Migration 0014: the line of what Pentad is worth, as each evening worked it out (SCR-004), and every correction in it. Both
-- are journal: a split listed late gives a new line and new corrections, and the old ones stay. The account's own figures
-- are in equity_snapshots and are never touched.
CREATE TABLE value_lines (
  id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, london_date TEXT NOT NULL, started_on TEXT NOT NULL, line_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_value_lines_account ON value_lines(account_id, london_date);
CREATE TRIGGER value_lines_no_update BEFORE UPDATE ON value_lines BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_lines'); END;
CREATE TRIGGER value_lines_no_delete BEFORE DELETE ON value_lines BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_lines'); END;
CREATE TRIGGER value_lines_no_replace BEFORE INSERT ON value_lines WHEN EXISTS (SELECT 1 FROM value_lines WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_lines'); END;
CREATE TRIGGER value_lines_rowid AFTER INSERT ON value_lines WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_lines'); END;

-- `source` names what explains it: the split, the provider's event, the fill or the broker's activity. `qty` is shares, `cents` cash,
-- counted beside the account's own figure from `session_date` on. For a payment, `cents` is what that day's return leaves out.
CREATE TABLE value_corrections (
  id TEXT PRIMARY KEY NOT NULL, run_id TEXT NOT NULL, account_id TEXT NOT NULL, symbol TEXT NOT NULL, session_date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('split','split_followed','sold','dividend','dividend_paid','paid_in','paid_out','not_explained','not_comparable')),
  ex_date TEXT, source TEXT NOT NULL, qty TEXT NOT NULL, cents INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TRIGGER value_corrections_no_update BEFORE UPDATE ON value_corrections BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_corrections'); END;
CREATE TRIGGER value_corrections_no_delete BEFORE DELETE ON value_corrections BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_corrections'); END;
CREATE TRIGGER value_corrections_no_replace BEFORE INSERT ON value_corrections WHEN EXISTS (SELECT 1 FROM value_corrections WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_corrections'); END;
CREATE TRIGGER value_corrections_rowid AFTER INSERT ON value_corrections WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: value_corrections'); END;

-- A publication is of a run that exists, on that run's own account and day. Otherwise one wrong date far ahead would keep every
-- later evening from publishing.
CREATE TRIGGER publications_of_a_run BEFORE INSERT ON publications WHEN NOT EXISTS (SELECT 1 FROM publications WHERE id = NEW.id) -- a second one is for the guard of 0010 to refuse
  AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.id = NEW.id AND r.account_id = NEW.account_id AND r.london_date = NEW.london_date)
BEGIN SELECT RAISE(ABORT, 'publication refused: not of a run on its own day'); END;
