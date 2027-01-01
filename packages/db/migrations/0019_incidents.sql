-- Migration 0019: a record of each safety incident, and one of its end (APP-240, APP-254).
-- The code before knows neither table and nothing of its own changes. They are for reading: neither the switch nor the risk gate asks them.

-- Both times have to be times: a row can't be put right later, and compared with what is no time an end would pass.
-- One row when code first saw it. `kind` is a word of the code's own list and not checked against one here, because SQLite can't widen a
-- check later; a word that a screen doesn't know shows as "another event" (APP-255). `about` is the id of what set it off, such as the
-- switch event or the buy that has no stop-loss, so that what happened is read from the journal itself and isn't told a second time here.
CREATE TABLE incidents (
  id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('paper','live')),
  kind TEXT NOT NULL CHECK (kind <> '' AND kind NOT GLOB '*[^a-z_]*'), symbol TEXT, about TEXT NOT NULL CHECK (about <> ''),
  seen_at TEXT NOT NULL CHECK (seen_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*' AND julianday(seen_at) IS NOT NULL), created_at TEXT NOT NULL
);
-- One row when code saw that it was over. Without one it isn't over, or nobody knows.
CREATE TABLE incident_ends (
  id TEXT PRIMARY KEY NOT NULL, incident_id TEXT NOT NULL UNIQUE,
  over_at TEXT NOT NULL CHECK (over_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*' AND julianday(over_at) IS NOT NULL), created_at TEXT NOT NULL
);
CREATE INDEX idx_incidents_about ON incidents(account_id, kind, about);

CREATE TRIGGER incidents_no_update BEFORE UPDATE ON incidents BEGIN SELECT RAISE(ABORT, 'journal is immutable: incidents'); END;
CREATE TRIGGER incidents_no_delete BEFORE DELETE ON incidents BEGIN SELECT RAISE(ABORT, 'journal is immutable: incidents'); END;
CREATE TRIGGER incidents_no_replace BEFORE INSERT ON incidents WHEN EXISTS (SELECT 1 FROM incidents WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: incidents'); END;
CREATE TRIGGER incidents_rowid AFTER INSERT ON incidents WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: incidents'); END;
CREATE TRIGGER incident_ends_no_update BEFORE UPDATE ON incident_ends BEGIN SELECT RAISE(ABORT, 'journal is immutable: incident_ends'); END;
CREATE TRIGGER incident_ends_no_delete BEFORE DELETE ON incident_ends BEGIN SELECT RAISE(ABORT, 'journal is immutable: incident_ends'); END;
CREATE TRIGGER incident_ends_no_replace BEFORE INSERT ON incident_ends WHEN EXISTS (SELECT 1 FROM incident_ends WHERE rowid = NEW.rowid OR id = NEW.id OR incident_id = NEW.incident_id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: incident_ends'); END;
CREATE TRIGGER incident_ends_rowid AFTER INSERT ON incident_ends WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: incident_ends'); END;

-- The same thing is one incident until it is over, however many rounds find it, also when two of them write at once. After that it is a
-- new one. A clash with an earlier row is for the guard above to refuse.
CREATE TRIGGER incidents_open BEFORE INSERT ON incidents
WHEN NOT EXISTS (SELECT 1 FROM incidents WHERE rowid = NEW.rowid OR id = NEW.id) AND EXISTS (
  SELECT 1 FROM incidents i WHERE i.account_id = NEW.account_id AND i.kind = NEW.kind AND i.about = NEW.about AND NOT EXISTS (SELECT 1 FROM incident_ends e WHERE e.incident_id = i.id)
) BEGIN SELECT RAISE(ABORT, 'incident refused: the same one is not over'); END;
-- An end belongs to an incident and never comes before it was seen.
CREATE TRIGGER incident_ends_seen BEFORE INSERT ON incident_ends
WHEN NOT EXISTS (SELECT 1 FROM incident_ends WHERE rowid = NEW.rowid OR id = NEW.id OR incident_id = NEW.incident_id) AND (
  NOT EXISTS (SELECT 1 FROM incidents WHERE id = NEW.incident_id)
  OR julianday(NEW.over_at) < (SELECT julianday(seen_at) FROM incidents WHERE id = NEW.incident_id)
) BEGIN SELECT RAISE(ABORT, 'end refused: not of an incident seen before it'); END;
