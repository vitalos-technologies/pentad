-- Migration 0020: the Owner's saved watchlists (APP-228, screen 28). A list is only a way of looking at names: nothing that researches, proposes or
-- buys reads this table. Every change is a new row with the whole list in it, and a removal is one without a name. The newest version counts. Journal.
-- The code before: it does not know the table.
CREATE TABLE saved_lists (
  id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, list_id TEXT NOT NULL, version INTEGER NOT NULL CHECK (typeof(version) = 'integer' AND version >= 1),
  name TEXT CHECK (name IS NULL OR (length(name) BETWEEN 1 AND 40 AND name = trim(name))), symbols_json TEXT NOT NULL CHECK (json_type(symbols_json) = 'array'),
  created_at TEXT NOT NULL, UNIQUE (list_id, version), CHECK (name IS NOT NULL OR (version > 1 AND symbols_json = '[]'))
);
CREATE INDEX idx_saved_lists ON saved_lists(account_id, list_id, version);
CREATE TRIGGER saved_lists_no_update BEFORE UPDATE ON saved_lists BEGIN SELECT RAISE(ABORT, 'journal is immutable: saved_lists'); END;
CREATE TRIGGER saved_lists_no_delete BEFORE DELETE ON saved_lists BEGIN SELECT RAISE(ABORT, 'journal is immutable: saved_lists'); END;
CREATE TRIGGER saved_lists_no_replace BEFORE INSERT ON saved_lists WHEN EXISTS (SELECT 1 FROM saved_lists WHERE rowid = NEW.rowid OR id = NEW.id OR (list_id = NEW.list_id AND version = NEW.version)) BEGIN SELECT RAISE(ABORT, 'journal is immutable: saved_lists'); END;
CREATE TRIGGER saved_lists_rowid AFTER INSERT ON saved_lists WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: saved_lists'); END;
-- A list is one account's, in all of its versions.
CREATE TRIGGER saved_lists_one_account BEFORE INSERT ON saved_lists WHEN EXISTS (SELECT 1 FROM saved_lists WHERE list_id = NEW.list_id AND version <> NEW.version AND account_id <> NEW.account_id) BEGIN SELECT RAISE(ABORT, 'this list is another account''s'); END;
