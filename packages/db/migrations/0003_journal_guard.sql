-- Migration 0003: a journal row cannot be written over (JRN-001).
-- INSERT OR REPLACE removes the row it clashes with, and SQLite runs no DELETE trigger for that. These triggers stop any
-- insert that clashes with an existing row on its key, on any UNIQUE key, or on SQLite's own rowid. An ordinary insert has
-- no rowid yet and shows -1 there, so a second trigger keeps every real rowid above zero and the two can never meet.
-- They also stop INSERT OR IGNORE and ON CONFLICT DO NOTHING. A step that may run twice writes with
-- INSERT ... SELECT ... WHERE NOT EXISTS: services/worker/src/storage/journal.ts.
CREATE TRIGGER runs_no_replace BEFORE INSERT ON runs WHEN EXISTS (SELECT 1 FROM runs WHERE rowid = NEW.rowid OR (account_id = NEW.account_id AND london_date = NEW.london_date AND kind = NEW.kind) OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: runs'); END;
CREATE TRIGGER runs_rowid AFTER INSERT ON runs WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: runs'); END;
CREATE TRIGGER run_events_no_replace BEFORE INSERT ON run_events WHEN EXISTS (SELECT 1 FROM run_events WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: run_events'); END;
CREATE TRIGGER run_events_rowid AFTER INSERT ON run_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: run_events'); END;
CREATE TRIGGER job_runs_no_replace BEFORE INSERT ON job_runs WHEN EXISTS (SELECT 1 FROM job_runs WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: job_runs'); END;
CREATE TRIGGER job_runs_rowid AFTER INSERT ON job_runs WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: job_runs'); END;
CREATE TRIGGER fact_sheets_no_replace BEFORE INSERT ON fact_sheets WHEN EXISTS (SELECT 1 FROM fact_sheets WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: fact_sheets'); END;
CREATE TRIGGER fact_sheets_rowid AFTER INSERT ON fact_sheets WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: fact_sheets'); END;
CREATE TRIGGER agent_calls_no_replace BEFORE INSERT ON agent_calls WHEN EXISTS (SELECT 1 FROM agent_calls WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: agent_calls'); END;
CREATE TRIGGER agent_calls_rowid AFTER INSERT ON agent_calls WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: agent_calls'); END;
CREATE TRIGGER verdicts_no_replace BEFORE INSERT ON verdicts WHEN EXISTS (SELECT 1 FROM verdicts WHERE rowid = NEW.rowid OR (run_id = NEW.run_id AND symbol = NEW.symbol AND check_name = NEW.check_name) OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: verdicts'); END;
CREATE TRIGGER verdicts_rowid AFTER INSERT ON verdicts WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: verdicts'); END;
CREATE TRIGGER candidates_no_replace BEFORE INSERT ON candidates WHEN EXISTS (SELECT 1 FROM candidates WHERE rowid = NEW.rowid OR (run_id = NEW.run_id AND symbol = NEW.symbol) OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: candidates'); END;
CREATE TRIGGER candidates_rowid AFTER INSERT ON candidates WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: candidates'); END;
CREATE TRIGGER calls_no_replace BEFORE INSERT ON calls WHEN EXISTS (SELECT 1 FROM calls WHERE rowid = NEW.rowid OR (run_id = NEW.run_id AND symbol = NEW.symbol) OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: calls'); END;
CREATE TRIGGER calls_rowid AFTER INSERT ON calls WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: calls'); END;
CREATE TRIGGER rejected_actions_no_replace BEFORE INSERT ON rejected_actions WHEN EXISTS (SELECT 1 FROM rejected_actions WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: rejected_actions'); END;
CREATE TRIGGER rejected_actions_rowid AFTER INSERT ON rejected_actions WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: rejected_actions'); END;
CREATE TRIGGER proposals_no_replace BEFORE INSERT ON proposals WHEN EXISTS (SELECT 1 FROM proposals WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposals'); END;
CREATE TRIGGER proposals_rowid AFTER INSERT ON proposals WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposals'); END;
CREATE TRIGGER proposal_events_no_replace BEFORE INSERT ON proposal_events WHEN EXISTS (SELECT 1 FROM proposal_events WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposal_events'); END;
CREATE TRIGGER proposal_events_rowid AFTER INSERT ON proposal_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: proposal_events'); END;
CREATE TRIGGER risk_reviews_no_replace BEFORE INSERT ON risk_reviews WHEN EXISTS (SELECT 1 FROM risk_reviews WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: risk_reviews'); END;
CREATE TRIGGER risk_reviews_rowid AFTER INSERT ON risk_reviews WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: risk_reviews'); END;
CREATE TRIGGER owner_actions_no_replace BEFORE INSERT ON owner_actions WHEN EXISTS (SELECT 1 FROM owner_actions WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: owner_actions'); END;
CREATE TRIGGER owner_actions_rowid AFTER INSERT ON owner_actions WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: owner_actions'); END;
CREATE TRIGGER orders_no_replace BEFORE INSERT ON orders WHEN EXISTS (SELECT 1 FROM orders WHERE rowid = NEW.rowid OR client_order_id = NEW.client_order_id OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: orders'); END;
CREATE TRIGGER orders_rowid AFTER INSERT ON orders WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: orders'); END;
CREATE TRIGGER order_events_no_replace BEFORE INSERT ON order_events WHEN EXISTS (SELECT 1 FROM order_events WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: order_events'); END;
CREATE TRIGGER order_events_rowid AFTER INSERT ON order_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: order_events'); END;
CREATE TRIGGER fills_no_replace BEFORE INSERT ON fills WHEN EXISTS (SELECT 1 FROM fills WHERE rowid = NEW.rowid OR broker_fill_id = NEW.broker_fill_id OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: fills'); END;
CREATE TRIGGER fills_rowid AFTER INSERT ON fills WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: fills'); END;
CREATE TRIGGER external_events_no_replace BEFORE INSERT ON external_events WHEN EXISTS (SELECT 1 FROM external_events WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: external_events'); END;
CREATE TRIGGER external_events_rowid AFTER INSERT ON external_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: external_events'); END;
CREATE TRIGGER equity_snapshots_no_replace BEFORE INSERT ON equity_snapshots WHEN EXISTS (SELECT 1 FROM equity_snapshots WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: equity_snapshots'); END;
CREATE TRIGGER equity_snapshots_rowid AFTER INSERT ON equity_snapshots WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: equity_snapshots'); END;
CREATE TRIGGER trial_segments_no_replace BEFORE INSERT ON trial_segments WHEN EXISTS (SELECT 1 FROM trial_segments WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: trial_segments'); END;
CREATE TRIGGER trial_segments_rowid AFTER INSERT ON trial_segments WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: trial_segments'); END;
CREATE TRIGGER grades_no_replace BEFORE INSERT ON grades WHEN EXISTS (SELECT 1 FROM grades WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: grades'); END;
CREATE TRIGGER grades_rowid AFTER INSERT ON grades WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: grades'); END;
CREATE TRIGGER switch_events_no_replace BEFORE INSERT ON switch_events WHEN EXISTS (SELECT 1 FROM switch_events WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: switch_events'); END;
CREATE TRIGGER switch_events_rowid AFTER INSERT ON switch_events WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: switch_events'); END;
CREATE TRIGGER journal_manifests_no_replace BEFORE INSERT ON journal_manifests WHEN EXISTS (SELECT 1 FROM journal_manifests WHERE rowid = NEW.rowid OR london_date = NEW.london_date) BEGIN SELECT RAISE(ABORT, 'journal is immutable: journal_manifests'); END;
CREATE TRIGGER journal_manifests_rowid AFTER INSERT ON journal_manifests WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: journal_manifests'); END;
