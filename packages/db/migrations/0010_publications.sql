-- Migration 0010: that a run was published, once and as a whole (ENG-071). Written first in the batch that publishes, and
-- everything else in that batch asks for this row and for its own `attempt`, so two tries at once cannot both write. An
-- evening without a single call has one too. Journal.
CREATE TABLE publications (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, london_date TEXT NOT NULL, attempt TEXT NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_publications_day ON publications(account_id, london_date);
CREATE TRIGGER publications_no_update BEFORE UPDATE ON publications BEGIN SELECT RAISE(ABORT, 'journal is immutable: publications'); END;
CREATE TRIGGER publications_no_delete BEFORE DELETE ON publications BEGIN SELECT RAISE(ABORT, 'journal is immutable: publications'); END;
CREATE TRIGGER publications_no_replace BEFORE INSERT ON publications WHEN EXISTS (SELECT 1 FROM publications WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: publications'); END;
CREATE TRIGGER publications_rowid AFTER INSERT ON publications WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: publications'); END;
