-- Migration 0029: what official bodies publish in their own feeds (INT-071, ADR-045, config/official-sources.json): the title, the first lines, the address and the times.
-- Another text on the same page is a row of its own. Everything here is added once: nothing is changed and nothing is deleted.
CREATE TABLE intel_notices (id TEXT PRIMARY KEY NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, summary TEXT, at TEXT, fetched_at TEXT NOT NULL);
CREATE INDEX idx_intel_notices ON intel_notices(fetched_at);

CREATE TRIGGER intel_notices_no_update BEFORE UPDATE ON intel_notices BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_notices'); END;
CREATE TRIGGER intel_notices_no_delete BEFORE DELETE ON intel_notices BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_notices'); END;
