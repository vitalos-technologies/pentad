-- Pentad schema, migration 0001. Cloudflare D1 (SQLite).
-- Conventions (docs/46-database.md):
--   * ids are TEXT (ULID); times are TEXT in UTC ISO 8601; London dates are TEXT 'YYYY-MM-DD'.
--   * money is INTEGER cents; prices and quantities are TEXT decimals handled by packages/core/decimal.
--   * every table has account_id where the data belongs to an account, so more users later is not a rebuild.
--   * provider data is append-only by convention; journal tables are append-only by trigger (end of file).

CREATE TABLE accounts (
  id TEXT PRIMARY KEY, owner_email TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
);

-- ---------- reference and provider data (append-only by convention) ----------
CREATE TABLE universe_members (
  id TEXT PRIMARY KEY, universe_version TEXT NOT NULL, symbol TEXT NOT NULL, name TEXT NOT NULL,
  asset_class TEXT NOT NULL CHECK (asset_class IN ('us_equity','crypto')),
  grp TEXT NOT NULL CHECK (grp IN ('us','global','crypto')),
  sector TEXT, country TEXT, exchange TEXT, market_cap_usd INTEGER, rank INTEGER NOT NULL,
  qty_step TEXT NOT NULL, fractionable INTEGER NOT NULL DEFAULT 1,
  valid_from TEXT NOT NULL, valid_to TEXT
);
CREATE INDEX idx_universe_symbol ON universe_members(symbol, valid_from);
CREATE INDEX idx_universe_open ON universe_members(valid_to);

CREATE TABLE raw_fetches (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, endpoint TEXT NOT NULL, params_hash TEXT NOT NULL,
  status INTEGER NOT NULL, bytes INTEGER NOT NULL, r2_key TEXT, fetched_at TEXT NOT NULL
);
CREATE INDEX idx_raw_provider_time ON raw_fetches(provider, fetched_at);

CREATE TABLE bars_daily (
  symbol TEXT NOT NULL, session_date TEXT NOT NULL, open TEXT NOT NULL, high TEXT NOT NULL, low TEXT NOT NULL,
  close TEXT NOT NULL, volume TEXT NOT NULL, price_source TEXT NOT NULL, raw_id TEXT, fetched_at TEXT NOT NULL,
  PRIMARY KEY (symbol, session_date, fetched_at)
);

CREATE TABLE news_items (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, provider_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'news',
  headline TEXT NOT NULL, summary TEXT, source TEXT, author TEXT, url TEXT NOT NULL, image_url TEXT,
  published_at TEXT NOT NULL, headline_key TEXT NOT NULL, raw_id TEXT, fetched_at TEXT NOT NULL,
  UNIQUE (provider, provider_id)
);
CREATE INDEX idx_news_published ON news_items(published_at);
CREATE TABLE news_symbols (news_id TEXT NOT NULL, symbol TEXT NOT NULL, PRIMARY KEY (news_id, symbol));
CREATE INDEX idx_news_symbols_symbol ON news_symbols(symbol);

CREATE TABLE sec_filings (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, cik TEXT NOT NULL, accession TEXT NOT NULL UNIQUE, form TEXT NOT NULL,
  filed_at TEXT NOT NULL, period TEXT, title TEXT, url TEXT NOT NULL, raw_id TEXT, fetched_at TEXT NOT NULL
);
CREATE INDEX idx_filings_symbol ON sec_filings(symbol, filed_at);

CREATE TABLE company_facts (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, fact_key TEXT NOT NULL, taxonomy TEXT NOT NULL, tag TEXT NOT NULL,
  unit TEXT NOT NULL, value TEXT NOT NULL, period_start TEXT, period_end TEXT NOT NULL, fiscal_period TEXT,
  form TEXT, filed_at TEXT NOT NULL, accession TEXT, raw_id TEXT, fetched_at TEXT NOT NULL
);
CREATE INDEX idx_facts_symbol_key ON company_facts(symbol, fact_key, period_end);

CREATE TABLE earnings_events (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, event_date TEXT NOT NULL, hour TEXT, eps_estimate TEXT,
  eps_actual TEXT, revenue_estimate TEXT, revenue_actual TEXT, raw_id TEXT, fetched_at TEXT NOT NULL
);
CREATE INDEX idx_earnings_symbol ON earnings_events(symbol, event_date);
CREATE TABLE analyst_recs (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, period TEXT NOT NULL, strong_buy INTEGER, buy INTEGER, hold INTEGER,
  sell INTEGER, strong_sell INTEGER, raw_id TEXT, fetched_at TEXT NOT NULL
);
CREATE TABLE economic_events (
  id TEXT PRIMARY KEY, event_key TEXT NOT NULL, title TEXT NOT NULL, event_date TEXT NOT NULL, time_london TEXT,
  source TEXT NOT NULL, raw_id TEXT, fetched_at TEXT NOT NULL
);
CREATE TABLE coin_stats (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, market_cap_usd INTEGER, circulating_supply TEXT, change_7d_pct TEXT,
  change_30d_pct TEXT, raw_id TEXT, fetched_at TEXT NOT NULL
);

-- ---------- Owner state (mutable) ----------
CREATE TABLE watchlist_items (
  account_id TEXT NOT NULL, slot INTEGER NOT NULL, symbol TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, slot), UNIQUE (account_id, symbol)
);
CREATE TABLE saved_news (account_id TEXT NOT NULL, news_id TEXT NOT NULL, saved_at TEXT NOT NULL, PRIMARY KEY (account_id, news_id));
CREATE TABLE price_alerts (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, symbol TEXT NOT NULL, direction TEXT NOT NULL CHECK (direction IN ('above','below')),
  target TEXT NOT NULL, frequency TEXT NOT NULL CHECK (frequency IN ('once','daily','always')), push INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active', last_fired_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE reminders (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, event_kind TEXT NOT NULL, event_id TEXT NOT NULL, fire_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'set', created_at TEXT NOT NULL, UNIQUE (account_id, event_kind, event_id)
);
CREATE TABLE notifications (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL CHECK (category IN ('trades','research','alerts')),
  title TEXT NOT NULL, body TEXT NOT NULL, symbol TEXT, link TEXT NOT NULL, dedupe_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL, read_at TEXT, pushed_at TEXT
);
CREATE INDEX idx_notifications_time ON notifications(account_id, created_at);
CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  user_agent TEXT, proposal_alerts INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, last_ok_at TEXT
);

-- ---------- journal (append-only by trigger) ----------
CREATE TABLE runs (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, london_date TEXT NOT NULL, us_session_date TEXT, kind TEXT NOT NULL DEFAULT 'daily',
  universe_version TEXT NOT NULL, rules_hash TEXT NOT NULL, prompt_version TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (account_id, london_date, kind)
);
CREATE TABLE run_events (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('scheduled','running','complete','degraded','failed')),
  note TEXT, created_at TEXT NOT NULL
);
CREATE TABLE job_runs (
  id TEXT PRIMARY KEY, run_id TEXT, step TEXT NOT NULL, agent TEXT, started_at TEXT NOT NULL, finished_at TEXT,
  ok INTEGER NOT NULL, items INTEGER, dropped INTEGER, cost_micro_usd INTEGER, note TEXT, created_at TEXT NOT NULL
);
CREATE TABLE fact_sheets (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, symbol TEXT NOT NULL, agent TEXT NOT NULL, as_of TEXT NOT NULL,
  sheet_hash TEXT NOT NULL, item_count INTEGER NOT NULL, r2_key TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_sheets_symbol ON fact_sheets(symbol, agent, created_at);
CREATE TABLE agent_calls (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, symbol TEXT, agent TEXT NOT NULL, model TEXT NOT NULL, prompt_version TEXT NOT NULL,
  sheet_hash TEXT NOT NULL, tokens_in INTEGER, tokens_out INTEGER, cost_micro_usd INTEGER, latency_ms INTEGER,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok','rejected','error','skipped_budget','reused')), reject_reason TEXT, created_at TEXT NOT NULL
);
CREATE TABLE verdicts (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, symbol TEXT NOT NULL, check_name TEXT NOT NULL CHECK (check_name IN ('fundamentals','sentiment','technicals')),
  signal TEXT NOT NULL CHECK (signal IN ('+','=','-','none')), label TEXT NOT NULL, score INTEGER, bullish_pct INTEGER,
  above_200d_pct TEXT, rising_weeks INTEGER, avg_200d TEXT, text TEXT, short_reason TEXT, cited TEXT,
  reused_from TEXT, agent_call_id TEXT, created_at TEXT NOT NULL,
  UNIQUE (run_id, symbol, check_name)
);
CREATE INDEX idx_verdicts_symbol ON verdicts(symbol, created_at);
CREATE TABLE candidates (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, symbol TEXT NOT NULL, agree INTEGER NOT NULL, eligible INTEGER NOT NULL,
  ineligible_reason TEXT, score INTEGER NOT NULL, shortlisted INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE (run_id, symbol)
);
CREATE TABLE calls (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, account_id TEXT NOT NULL, symbol TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('buy','hold','sell')), weight_bps INTEGER, reason TEXT NOT NULL, cited TEXT,
  held INTEGER NOT NULL, opened INTEGER NOT NULL, note TEXT, created_at TEXT NOT NULL, UNIQUE (run_id, symbol)
);
CREATE INDEX idx_calls_symbol ON calls(account_id, symbol, created_at);
CREATE TABLE rejected_actions (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, symbol TEXT NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE proposals (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL, account_id TEXT NOT NULL, call_id TEXT NOT NULL, symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy','sell')), weight_bps INTEGER, notional_cents INTEGER, qty TEXT NOT NULL,
  order_type TEXT NOT NULL, limit_price TEXT, stop_price TEXT, max_cost_cents INTEGER, reference_price TEXT NOT NULL,
  initial_status TEXT NOT NULL CHECK (initial_status IN ('awaiting_approval','blocked')), created_at TEXT NOT NULL
);
CREATE TABLE proposal_events (
  id TEXT PRIMARY KEY, proposal_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('awaiting_approval','blocked','approved','skipped','expired','confirmed','failed_recheck','closed')),
  note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_proposal_events ON proposal_events(proposal_id, created_at);
CREATE TABLE risk_reviews (
  id TEXT PRIMARY KEY, proposal_id TEXT NOT NULL, stage TEXT NOT NULL CHECK (stage IN ('proposed','approved','confirmed')),
  passed INTEGER NOT NULL, checks_json TEXT NOT NULL, limits_json TEXT NOT NULL, portfolio_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE owner_actions (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, action TEXT NOT NULL, subject_kind TEXT, subject_id TEXT, shown_json TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, proposal_id TEXT, parent_order_id TEXT, client_order_id TEXT NOT NULL UNIQUE,
  broker TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('paper','live')), symbol TEXT NOT NULL,
  side TEXT NOT NULL, purpose TEXT NOT NULL CHECK (purpose IN ('entry','exit','stop','external')),
  order_type TEXT NOT NULL, time_in_force TEXT NOT NULL, qty TEXT NOT NULL, limit_price TEXT, stop_price TEXT,
  max_cost_cents INTEGER, created_at TEXT NOT NULL
);
CREATE TABLE order_events (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL, status TEXT NOT NULL, broker_order_id TEXT, filled_qty TEXT, avg_fill_price TEXT,
  note TEXT, broker_time TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_order_events ON order_events(order_id, created_at);
CREATE TABLE fills (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL, broker_fill_id TEXT NOT NULL UNIQUE, qty TEXT NOT NULL, price TEXT NOT NULL,
  amount_cents INTEGER NOT NULL, filled_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE external_events (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, kind TEXT NOT NULL, symbol TEXT, amount_cents INTEGER, detail_json TEXT,
  broker_time TEXT, created_at TEXT NOT NULL
);
CREATE TABLE equity_snapshots (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, taken_at TEXT NOT NULL, session_date TEXT, reason TEXT NOT NULL,
  value_cents INTEGER NOT NULL, cash_cents INTEGER NOT NULL, invested_cents INTEGER NOT NULL, benchmark_cents INTEGER,
  positions_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_equity_time ON equity_snapshots(account_id, taken_at);
CREATE TABLE trial_segments (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, started_on TEXT NOT NULL, starting_cash_cents INTEGER NOT NULL,
  baseline_json TEXT NOT NULL, benchmark_basket_json TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE grades (
  id TEXT PRIMARY KEY, subject_kind TEXT NOT NULL CHECK (subject_kind IN ('call','check')), subject_id TEXT NOT NULL,
  symbol TEXT NOT NULL, action TEXT NOT NULL, reference_price TEXT NOT NULL, mark_price TEXT NOT NULL, move_bps INTEGER NOT NULL,
  band_bps INTEGER NOT NULL, horizon_days INTEGER NOT NULL, days_elapsed INTEGER NOT NULL,
  grade TEXT NOT NULL CHECK (grade IN ('right','wrong')), final INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_grades_subject ON grades(subject_kind, subject_id, created_at);
CREATE TABLE switch_events (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('on','off')), cause TEXT NOT NULL,
  detail TEXT, created_at TEXT NOT NULL
);
CREATE TABLE journal_manifests (
  london_date TEXT PRIMARY KEY, row_count INTEGER NOT NULL, manifest_hash TEXT NOT NULL, prev_hash TEXT, r2_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- ---------- immutability: journal tables reject UPDATE and DELETE (JRN-001) ----------
CREATE TRIGGER runs_no_update BEFORE UPDATE ON runs BEGIN SELECT RAISE(ABORT, 'journal is immutable: runs'); END;
CREATE TRIGGER runs_no_delete BEFORE DELETE ON runs BEGIN SELECT RAISE(ABORT, 'journal is immutable: runs'); END;
CREATE TRIGGER run_events_no_update BEFORE UPDATE ON run_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: run_events'); END;
CREATE TRIGGER run_events_no_delete BEFORE DELETE ON run_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: run_events'); END;
CREATE TRIGGER job_runs_no_update BEFORE UPDATE ON job_runs BEGIN SELECT RAISE(ABORT, 'journal is immutable: job_runs'); END;
CREATE TRIGGER job_runs_no_delete BEFORE DELETE ON job_runs BEGIN SELECT RAISE(ABORT, 'journal is immutable: job_runs'); END;
CREATE TRIGGER fact_sheets_no_update BEFORE UPDATE ON fact_sheets BEGIN SELECT RAISE(ABORT, 'journal is immutable: fact_sheets'); END;
CREATE TRIGGER fact_sheets_no_delete BEFORE DELETE ON fact_sheets BEGIN SELECT RAISE(ABORT, 'journal is immutable: fact_sheets'); END;
CREATE TRIGGER agent_calls_no_update BEFORE UPDATE ON agent_calls BEGIN SELECT RAISE(ABORT, 'journal is immutable: agent_calls'); END;
CREATE TRIGGER agent_calls_no_delete BEFORE DELETE ON agent_calls BEGIN SELECT RAISE(ABORT, 'journal is immutable: agent_calls'); END;
CREATE TRIGGER verdicts_no_update BEFORE UPDATE ON verdicts BEGIN SELECT RAISE(ABORT, 'journal is immutable: verdicts'); END;
CREATE TRIGGER verdicts_no_delete BEFORE DELETE ON verdicts BEGIN SELECT RAISE(ABORT, 'journal is immutable: verdicts'); END;
CREATE TRIGGER candidates_no_update BEFORE UPDATE ON candidates BEGIN SELECT RAISE(ABORT, 'journal is immutable: candidates'); END;
CREATE TRIGGER candidates_no_delete BEFORE DELETE ON candidates BEGIN SELECT RAISE(ABORT, 'journal is immutable: candidates'); END;
CREATE TRIGGER calls_no_update BEFORE UPDATE ON calls BEGIN SELECT RAISE(ABORT, 'journal is immutable: calls'); END;
CREATE TRIGGER calls_no_delete BEFORE DELETE ON calls BEGIN SELECT RAISE(ABORT, 'journal is immutable: calls'); END;
CREATE TRIGGER rejected_actions_no_update BEFORE UPDATE ON rejected_actions BEGIN SELECT RAISE(ABORT, 'journal is immutable: rejected_actions'); END;
CREATE TRIGGER rejected_actions_no_delete BEFORE DELETE ON rejected_actions BEGIN SELECT RAISE(ABORT, 'journal is immutable: rejected_actions'); END;
CREATE TRIGGER proposals_no_update BEFORE UPDATE ON proposals BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposals'); END;
CREATE TRIGGER proposals_no_delete BEFORE DELETE ON proposals BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposals'); END;
CREATE TRIGGER proposal_events_no_update BEFORE UPDATE ON proposal_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposal_events'); END;
CREATE TRIGGER proposal_events_no_delete BEFORE DELETE ON proposal_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposal_events'); END;
CREATE TRIGGER risk_reviews_no_update BEFORE UPDATE ON risk_reviews BEGIN SELECT RAISE(ABORT, 'journal is immutable: risk_reviews'); END;
CREATE TRIGGER risk_reviews_no_delete BEFORE DELETE ON risk_reviews BEGIN SELECT RAISE(ABORT, 'journal is immutable: risk_reviews'); END;
CREATE TRIGGER owner_actions_no_update BEFORE UPDATE ON owner_actions BEGIN SELECT RAISE(ABORT, 'journal is immutable: owner_actions'); END;
CREATE TRIGGER owner_actions_no_delete BEFORE DELETE ON owner_actions BEGIN SELECT RAISE(ABORT, 'journal is immutable: owner_actions'); END;
CREATE TRIGGER orders_no_update BEFORE UPDATE ON orders BEGIN SELECT RAISE(ABORT, 'journal is immutable: orders'); END;
CREATE TRIGGER orders_no_delete BEFORE DELETE ON orders BEGIN SELECT RAISE(ABORT, 'journal is immutable: orders'); END;
CREATE TRIGGER order_events_no_update BEFORE UPDATE ON order_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: order_events'); END;
CREATE TRIGGER order_events_no_delete BEFORE DELETE ON order_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: order_events'); END;
CREATE TRIGGER fills_no_update BEFORE UPDATE ON fills BEGIN SELECT RAISE(ABORT, 'journal is immutable: fills'); END;
CREATE TRIGGER fills_no_delete BEFORE DELETE ON fills BEGIN SELECT RAISE(ABORT, 'journal is immutable: fills'); END;
CREATE TRIGGER external_events_no_update BEFORE UPDATE ON external_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: external_events'); END;
CREATE TRIGGER external_events_no_delete BEFORE DELETE ON external_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: external_events'); END;
CREATE TRIGGER equity_snapshots_no_update BEFORE UPDATE ON equity_snapshots BEGIN SELECT RAISE(ABORT, 'journal is immutable: equity_snapshots'); END;
CREATE TRIGGER equity_snapshots_no_delete BEFORE DELETE ON equity_snapshots BEGIN SELECT RAISE(ABORT, 'journal is immutable: equity_snapshots'); END;
CREATE TRIGGER trial_segments_no_update BEFORE UPDATE ON trial_segments BEGIN SELECT RAISE(ABORT, 'journal is immutable: trial_segments'); END;
CREATE TRIGGER trial_segments_no_delete BEFORE DELETE ON trial_segments BEGIN SELECT RAISE(ABORT, 'journal is immutable: trial_segments'); END;
CREATE TRIGGER grades_no_update BEFORE UPDATE ON grades BEGIN SELECT RAISE(ABORT, 'journal is immutable: grades'); END;
CREATE TRIGGER grades_no_delete BEFORE DELETE ON grades BEGIN SELECT RAISE(ABORT, 'journal is immutable: grades'); END;
CREATE TRIGGER switch_events_no_update BEFORE UPDATE ON switch_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: switch_events'); END;
CREATE TRIGGER switch_events_no_delete BEFORE DELETE ON switch_events BEGIN SELECT RAISE(ABORT, 'journal is immutable: switch_events'); END;
CREATE TRIGGER journal_manifests_no_update BEFORE UPDATE ON journal_manifests BEGIN SELECT RAISE(ABORT, 'journal is immutable: journal_manifests'); END;
CREATE TRIGGER journal_manifests_no_delete BEFORE DELETE ON journal_manifests BEGIN SELECT RAISE(ABORT, 'journal is immutable: journal_manifests'); END;
