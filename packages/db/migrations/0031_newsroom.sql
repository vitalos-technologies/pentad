-- Migration 0031: the newsroom (ADR-042, docs/37-newsroom.md). New tables only, all named intel_news_*, beside intel_notices of 0029: nothing reads or writes them while it is switched off in config/intelligence.json.
-- Everything here is added once and never changed: an article that turned out to be wrong gets a row in intel_news_notes.

-- The sheet an article was written from, and the sheet of one that was dropped. `id`: the kind, the subject and the day.
CREATE TABLE intel_news_sheets (id TEXT PRIMARY KEY, as_of TEXT NOT NULL, sheet TEXT NOT NULL);

-- An article that has passed every check but the last. `body`: the sentences, each with the lines of the sheet it rests on. `graphics`: put together by code from the same records.
-- `editor_model`: the one that checked it. It is published when intel_news_decisions says so, and never before.
CREATE TABLE intel_news_articles (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('economy','ahead','briefing','week','notice','press')), subject TEXT NOT NULL, london_date TEXT NOT NULL,
  title TEXT NOT NULL, standfirst TEXT NOT NULL, body TEXT NOT NULL, graphics TEXT NOT NULL, names TEXT NOT NULL, sources TEXT NOT NULL,
  significance INTEGER NOT NULL CHECK (significance BETWEEN 0 AND 100), written_at TEXT NOT NULL, model TEXT NOT NULL, editor_model TEXT NOT NULL, prompt_version TEXT NOT NULL, rewritten INTEGER NOT NULL CHECK (rewritten IN (0,1)), cost_micro_usd INTEGER NOT NULL CHECK (cost_micro_usd >= 0)
);
CREATE INDEX idx_intel_news_articles_time ON intel_news_articles(written_at);
CREATE INDEX idx_intel_news_articles_day ON intel_news_articles(london_date);

-- The last word on an article, once. `place`: where it stands in its edition, from 1. `layer` and `why`: who left it out, and the reason.
CREATE TABLE intel_news_decisions (
  article_id TEXT PRIMARY KEY, edition TEXT NOT NULL, verdict TEXT NOT NULL CHECK (verdict IN ('published','dropped')), place INTEGER CHECK (place >= 1), layer TEXT CHECK (layer IN ('code again','chief editor')), why TEXT, decided_at TEXT NOT NULL,
  CHECK (verdict = 'published' AND place IS NOT NULL AND why IS NULL OR verdict = 'dropped' AND layer IS NOT NULL AND why IS NOT NULL)
);
CREATE INDEX idx_intel_news_decisions ON intel_news_decisions(verdict, decided_at);

-- What was refused before that: by which layer, by which of its rules, and the last draft. No screen shows a draft.
CREATE TABLE intel_news_drops (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, london_date TEXT NOT NULL, layer TEXT NOT NULL CHECK (layer IN ('code','fact editor','standards editor')), reasons TEXT NOT NULL, draft TEXT,
  dropped_at TEXT NOT NULL, model TEXT NOT NULL, prompt_version TEXT NOT NULL, cost_micro_usd INTEGER NOT NULL CHECK (cost_micro_usd >= 0)
);
CREATE INDEX idx_intel_news_drops_day ON intel_news_drops(london_date);

-- A record behind an article was changed after it came out. `record`: the new row it is about.
CREATE TABLE intel_news_notes (id TEXT PRIMARY KEY, article_id TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('correction','withdrawn')), text TEXT NOT NULL, record TEXT NOT NULL, noted_at TEXT NOT NULL);
CREATE INDEX idx_intel_news_notes ON intel_news_notes(article_id, state);

CREATE TRIGGER intel_news_sheets_no_update BEFORE UPDATE ON intel_news_sheets BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_sheets'); END;
CREATE TRIGGER intel_news_sheets_no_delete BEFORE DELETE ON intel_news_sheets BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_sheets'); END;
CREATE TRIGGER intel_news_articles_no_update BEFORE UPDATE ON intel_news_articles BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_articles'); END;
CREATE TRIGGER intel_news_articles_no_delete BEFORE DELETE ON intel_news_articles BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_articles'); END;
CREATE TRIGGER intel_news_decisions_no_update BEFORE UPDATE ON intel_news_decisions BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_decisions'); END;
CREATE TRIGGER intel_news_decisions_no_delete BEFORE DELETE ON intel_news_decisions BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_decisions'); END;
CREATE TRIGGER intel_news_drops_no_update BEFORE UPDATE ON intel_news_drops BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_drops'); END;
CREATE TRIGGER intel_news_drops_no_delete BEFORE DELETE ON intel_news_drops BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_drops'); END;
CREATE TRIGGER intel_news_notes_no_update BEFORE UPDATE ON intel_news_notes BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_notes'); END;
CREATE TRIGGER intel_news_notes_no_delete BEFORE DELETE ON intel_news_notes BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_news_notes'); END;
