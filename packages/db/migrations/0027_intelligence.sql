-- Migration 0027: the Intelligence Engine (ADR-037, docs/36-intelligence.md). New tables only, all named intel_*: the code before knows none of them.
-- What was read or worked out is only ever added; the three tables that hold a state (intel_stories, intel_findings, intel_alert_prefs) are written over.

-- One try at a source: what came, what fitted a name. The state of a source is worked out from these.
CREATE TABLE intel_fetches (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, slot TEXT NOT NULL, ok INTEGER NOT NULL CHECK (ok IN (0,1)), items INTEGER NOT NULL DEFAULT 0, kept INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0, newest_at TEXT, note TEXT, started_at TEXT NOT NULL, finished_at TEXT NOT NULL
);
CREATE INDEX idx_intel_fetches ON intel_fetches(source, started_at);
CREATE INDEX idx_intel_fetches_slot ON intel_fetches(source, slot, ok);

-- A row of a GDELT file that fits a name. No headline is stored (INT-011): title_key and sig only tell copies apart.
CREATE TABLE intel_articles (
  id TEXT PRIMARY KEY, url TEXT NOT NULL, site TEXT NOT NULL, owner_key TEXT NOT NULL, standing INTEGER NOT NULL CHECK (standing BETWEEN 0 AND 3), title_key TEXT NOT NULL, sig TEXT NOT NULL,
  tone REAL, words INTEGER, themes TEXT, event_type TEXT, direction INTEGER CHECK (direction IN (-1,0,1)), published_at TEXT, seen_at TEXT NOT NULL, fetched_at TEXT NOT NULL
);
CREATE INDEX idx_intel_articles_seen ON intel_articles(seen_at);
CREATE TABLE intel_mentions (
  article_id TEXT NOT NULL, symbol TEXT NOT NULL, confidence INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100), state TEXT NOT NULL CHECK (state IN ('counts','aside')), why TEXT NOT NULL,
  seen_at TEXT NOT NULL, PRIMARY KEY (article_id, symbol)
);
CREATE INDEX idx_intel_mentions ON intel_mentions(symbol, state, seen_at);

-- A story about a name: its copies put together. Written over while copies still come in; it can be made again from the articles.
CREATE TABLE intel_stories (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, event_type TEXT, direction INTEGER CHECK (direction IN (-1,0,1)), articles INTEGER NOT NULL, sites INTEGER NOT NULL, best_standing INTEGER NOT NULL,
  tone REAL, lead_url TEXT NOT NULL, lead_site TEXT NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_intel_stories ON intel_stories(symbol, last_seen);
CREATE INDEX idx_intel_stories_time ON intel_stories(last_seen);
-- For what is usual: one row a name and hour, written once the hour is over. `files` of four were read; an hour with none has no row.
CREATE TABLE intel_counts (
  symbol TEXT NOT NULL, hour TEXT NOT NULL, stories INTEGER NOT NULL, articles INTEGER NOT NULL, sites INTEGER NOT NULL, tone_sum REAL NOT NULL, files INTEGER NOT NULL, PRIMARY KEY (symbol, hour)
);

-- One line of a Form 4. `kind` is what the SEC's transaction code means; `planned` is the box for a trading plan (10b5-1), null when the form doesn't say; `amended`: the form was a 4/A.
CREATE TABLE intel_insiders (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, accession TEXT NOT NULL, person_key TEXT NOT NULL, person TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('ceo','cfo','officer','director','owner','other')), title TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('buy','sale','award','option','tax','gift','private','other')), code TEXT NOT NULL, planned INTEGER CHECK (planned IN (0,1)), qty TEXT NOT NULL, price TEXT, value_cents INTEGER,
  held_after TEXT, traded_on TEXT NOT NULL, filed_at TEXT NOT NULL, url TEXT NOT NULL, raw_id TEXT, fetched_at TEXT NOT NULL, amended INTEGER NOT NULL DEFAULT 0 CHECK (amended IN (0,1))
);
CREATE INDEX idx_intel_insiders ON intel_insiders(symbol, filed_at);
CREATE INDEX idx_intel_insiders_time ON intel_insiders(filed_at);

-- What happened to a company: from a filing (sure) or from stories (as many sites say).
CREATE TABLE intel_events (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, type TEXT NOT NULL, direction INTEGER NOT NULL CHECK (direction IN (-1,0,1)), weight INTEGER NOT NULL CHECK (weight BETWEEN 1 AND 3), lasts_days INTEGER NOT NULL,
  confidence INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100), standing TEXT NOT NULL CHECK (standing IN ('confirmed','reported')), source TEXT NOT NULL, ref TEXT NOT NULL, url TEXT NOT NULL, detail TEXT,
  announced_at TEXT NOT NULL, fetched_at TEXT NOT NULL, UNIQUE (symbol, type, ref)
);
CREATE INDEX idx_intel_events ON intel_events(symbol, announced_at);
CREATE INDEX idx_intel_events_time ON intel_events(announced_at);

CREATE TABLE intel_macro (
  id TEXT PRIMARY KEY, series TEXT NOT NULL, period TEXT NOT NULL, value TEXT, unit TEXT, title TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('due','out','news')), source TEXT NOT NULL, url TEXT NOT NULL,
  at TEXT NOT NULL, fetched_at TEXT NOT NULL
);
CREATE INDEX idx_intel_macro ON intel_macro(series, at);
CREATE INDEX idx_intel_macro_time ON intel_macro(at);
-- A source's newest answer about the days ahead is asked for every hour.
CREATE INDEX idx_intel_macro_due ON intel_macro(source, fetched_at) WHERE state = 'due';
CREATE TABLE intel_moods (id TEXT PRIMARY KEY, name TEXT NOT NULL, day TEXT NOT NULL, value INTEGER NOT NULL CHECK (value BETWEEN 0 AND 100), label TEXT NOT NULL, fetched_at TEXT NOT NULL, UNIQUE (name, day, value));

-- A reading, kept only when it says something else than the one before. `subject` is a symbol, 'sector:<name>', 'market' or 'crypto'. `value` null: no reading, and `why` says what is missing.
CREATE TABLE intel_readings (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, reading TEXT NOT NULL, value REAL, level TEXT, direction TEXT CHECK (direction IN ('improving','stable','deteriorating','mixed')),
  freshness TEXT NOT NULL CHECK (freshness IN ('live','recent','ageing','stale','unavailable')), why TEXT, parts TEXT NOT NULL, evidence TEXT NOT NULL, sum_version TEXT NOT NULL, as_of TEXT NOT NULL, created_at TEXT NOT NULL,
  CHECK (value IS NOT NULL OR why IS NOT NULL), UNIQUE (subject, reading, as_of)
);
-- With the value in it, a name's course is read from the index alone.
CREATE INDEX idx_intel_readings ON intel_readings(subject, reading, as_of, value);

-- A risk or an opportunity that is open or was. Written over: level, last look, end.
CREATE TABLE intel_findings (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('risk','opportunity')), subject TEXT NOT NULL, level TEXT NOT NULL, strength INTEGER NOT NULL CHECK (strength BETWEEN 0 AND 100), body TEXT NOT NULL,
  opened_at TEXT NOT NULL, changed_at TEXT NOT NULL, closed_at TEXT, closed_why TEXT
);
CREATE UNIQUE INDEX idx_intel_findings_open ON intel_findings(kind, subject) WHERE closed_at IS NULL;
CREATE INDEX idx_intel_findings_time ON intel_findings(opened_at);
CREATE INDEX idx_intel_findings_subject ON intel_findings(subject, opened_at);

CREATE TABLE intel_reports (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, sheet_hash TEXT NOT NULL, sheet_key TEXT NOT NULL, model TEXT NOT NULL, prompt_version TEXT NOT NULL, outcome TEXT NOT NULL CHECK (outcome IN ('ok','rejected','error','skipped_budget')),
  body TEXT, kept INTEGER NOT NULL DEFAULT 0, dropped INTEGER NOT NULL DEFAULT 0, tokens_in INTEGER, tokens_out INTEGER, cost_micro_usd INTEGER NOT NULL DEFAULT 0, as_of TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_intel_reports ON intel_reports(subject, created_at);
CREATE INDEX idx_intel_reports_time ON intel_reports(created_at);

-- Portfolio A and portfolio B, played on paper inside Pentad. One row a portfolio and day, and one a trade. `state`: what the next evening begins from (what was paid, the
-- stops, the orders that wait) and what its manager said that evening.
CREATE TABLE intel_shadow_days (
  portfolio TEXT NOT NULL CHECK (portfolio IN ('A','B')), day TEXT NOT NULL, value_cents INTEGER NOT NULL, cash_cents INTEGER NOT NULL, holdings TEXT NOT NULL, state TEXT NOT NULL, benchmark_cents INTEGER, rules TEXT NOT NULL, run_id TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (portfolio, day)
);
CREATE TABLE intel_shadow_trades (
  id TEXT PRIMARY KEY, portfolio TEXT NOT NULL CHECK (portfolio IN ('A','B')), symbol TEXT NOT NULL, side TEXT NOT NULL CHECK (side IN ('buy','sell')), qty TEXT NOT NULL, price TEXT NOT NULL, cost_cents INTEGER NOT NULL,
  why TEXT NOT NULL, decided_on TEXT NOT NULL, filled_on TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (portfolio, symbol, side, decided_on)
);

CREATE TABLE intel_alert_prefs (
  account_id TEXT NOT NULL, kind TEXT NOT NULL, on_off INTEGER NOT NULL CHECK (on_off IN (0,1)), level TEXT NOT NULL CHECK (level IN ('low','moderate','elevated','high','critical')), names TEXT NOT NULL CHECK (names IN ('held','pinned','all')),
  updated_at TEXT NOT NULL, PRIMARY KEY (account_id, kind)
);
CREATE TABLE intel_quiet_hours (account_id TEXT PRIMARY KEY, begins TEXT NOT NULL, ends TEXT NOT NULL, updated_at TEXT NOT NULL);

-- Added and never changed. Nothing is deleted either; how long the articles stay is decided when their size is known (docs/36-intelligence.md).
CREATE TRIGGER intel_fetches_no_update BEFORE UPDATE ON intel_fetches BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_fetches'); END;
CREATE TRIGGER intel_fetches_no_delete BEFORE DELETE ON intel_fetches BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_fetches'); END;
CREATE TRIGGER intel_articles_no_update BEFORE UPDATE ON intel_articles BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_articles'); END;
CREATE TRIGGER intel_articles_no_delete BEFORE DELETE ON intel_articles BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_articles'); END;
CREATE TRIGGER intel_mentions_no_update BEFORE UPDATE ON intel_mentions BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_mentions'); END;
CREATE TRIGGER intel_mentions_no_delete BEFORE DELETE ON intel_mentions BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_mentions'); END;
CREATE TRIGGER intel_counts_no_update BEFORE UPDATE ON intel_counts BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_counts'); END;
CREATE TRIGGER intel_counts_no_delete BEFORE DELETE ON intel_counts BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_counts'); END;
CREATE TRIGGER intel_insiders_no_update BEFORE UPDATE ON intel_insiders BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_insiders'); END;
CREATE TRIGGER intel_insiders_no_delete BEFORE DELETE ON intel_insiders BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_insiders'); END;
CREATE TRIGGER intel_events_no_update BEFORE UPDATE ON intel_events BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_events'); END;
CREATE TRIGGER intel_events_no_delete BEFORE DELETE ON intel_events BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_events'); END;
CREATE TRIGGER intel_macro_no_update BEFORE UPDATE ON intel_macro BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_macro'); END;
CREATE TRIGGER intel_macro_no_delete BEFORE DELETE ON intel_macro BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_macro'); END;
CREATE TRIGGER intel_moods_no_update BEFORE UPDATE ON intel_moods BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_moods'); END;
CREATE TRIGGER intel_moods_no_delete BEFORE DELETE ON intel_moods BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_moods'); END;
CREATE TRIGGER intel_readings_no_update BEFORE UPDATE ON intel_readings BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_readings'); END;
CREATE TRIGGER intel_readings_no_delete BEFORE DELETE ON intel_readings BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_readings'); END;
CREATE TRIGGER intel_reports_no_update BEFORE UPDATE ON intel_reports BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_reports'); END;
CREATE TRIGGER intel_reports_no_delete BEFORE DELETE ON intel_reports BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_reports'); END;
CREATE TRIGGER intel_shadow_days_no_update BEFORE UPDATE ON intel_shadow_days BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_shadow_days'); END;
CREATE TRIGGER intel_shadow_days_no_delete BEFORE DELETE ON intel_shadow_days BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_shadow_days'); END;
CREATE TRIGGER intel_shadow_trades_no_update BEFORE UPDATE ON intel_shadow_trades BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_shadow_trades'); END;
CREATE TRIGGER intel_shadow_trades_no_delete BEFORE DELETE ON intel_shadow_trades BEGIN SELECT RAISE(ABORT, 'kept as it came: intel_shadow_trades'); END;
