-- Migration 0028: a journal row has its key (JRN-003). SQLite takes a text key without a value, unless the column says NOT NULL, and then as often as it likes.
-- The evening's seal tells rows apart by that key, so one without it could not be named, and two of them not be told apart. The tables from 0014 on say
-- NOT NULL themselves. An old table cannot be given that without being written anew, which no migration may do to the journal, so a guard refuses the row.
-- publications is not among them: it takes only the row of a run that exists (0014), and so none without a key.
-- The code before: it writes every journal row with its key, as it always has; no column, view or row changes.
CREATE TRIGGER runs_has_key BEFORE INSERT ON runs WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: runs'); END;
CREATE TRIGGER run_events_has_key BEFORE INSERT ON run_events WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: run_events'); END;
CREATE TRIGGER job_runs_has_key BEFORE INSERT ON job_runs WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: job_runs'); END;
CREATE TRIGGER fact_sheets_has_key BEFORE INSERT ON fact_sheets WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: fact_sheets'); END;
CREATE TRIGGER agent_calls_has_key BEFORE INSERT ON agent_calls WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: agent_calls'); END;
CREATE TRIGGER verdicts_has_key BEFORE INSERT ON verdicts WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: verdicts'); END;
CREATE TRIGGER candidates_has_key BEFORE INSERT ON candidates WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: candidates'); END;
CREATE TRIGGER calls_has_key BEFORE INSERT ON calls WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: calls'); END;
CREATE TRIGGER rejected_actions_has_key BEFORE INSERT ON rejected_actions WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: rejected_actions'); END;
CREATE TRIGGER proposals_has_key BEFORE INSERT ON proposals WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: proposals'); END;
CREATE TRIGGER proposal_events_has_key BEFORE INSERT ON proposal_events WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: proposal_events'); END;
CREATE TRIGGER risk_reviews_has_key BEFORE INSERT ON risk_reviews WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: risk_reviews'); END;
CREATE TRIGGER owner_actions_has_key BEFORE INSERT ON owner_actions WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: owner_actions'); END;
CREATE TRIGGER orders_has_key BEFORE INSERT ON orders WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: orders'); END;
CREATE TRIGGER order_events_has_key BEFORE INSERT ON order_events WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: order_events'); END;
CREATE TRIGGER fills_has_key BEFORE INSERT ON fills WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: fills'); END;
CREATE TRIGGER external_events_has_key BEFORE INSERT ON external_events WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: external_events'); END;
CREATE TRIGGER equity_snapshots_has_key BEFORE INSERT ON equity_snapshots WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: equity_snapshots'); END;
CREATE TRIGGER trial_segments_has_key BEFORE INSERT ON trial_segments WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: trial_segments'); END;
CREATE TRIGGER grades_has_key BEFORE INSERT ON grades WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: grades'); END;
CREATE TRIGGER switch_events_has_key BEFORE INSERT ON switch_events WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: switch_events'); END;
CREATE TRIGGER loss_days_has_key BEFORE INSERT ON loss_days WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: loss_days'); END;
CREATE TRIGGER listed_splits_has_key BEFORE INSERT ON listed_splits WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: listed_splits'); END;
CREATE TRIGGER listed_events_has_key BEFORE INSERT ON listed_events WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: listed_events'); END;
CREATE TRIGGER passkeys_has_key BEFORE INSERT ON passkeys WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkeys'); END;
CREATE TRIGGER passkey_challenges_has_key BEFORE INSERT ON passkey_challenges WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_challenges'); END;
CREATE TRIGGER passkey_uses_has_key BEFORE INSERT ON passkey_uses WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_uses'); END;
CREATE TRIGGER passkey_removals_has_key BEFORE INSERT ON passkey_removals WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_removals'); END;
CREATE TRIGGER passkey_questions_has_key BEFORE INSERT ON passkey_questions WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_questions'); END;
CREATE TRIGGER passkey_codes_has_key BEFORE INSERT ON passkey_codes WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_codes'); END;
CREATE TRIGGER passkey_codes_typed_has_key BEFORE INSERT ON passkey_codes_typed WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_codes_typed'); END;
CREATE TRIGGER passkey_resets_has_key BEFORE INSERT ON passkey_resets WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_resets'); END;
CREATE TRIGGER passkey_reset_cancels_has_key BEFORE INSERT ON passkey_reset_cancels WHEN NEW.id IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: passkey_reset_cancels'); END;
CREATE TRIGGER journal_manifests_has_key BEFORE INSERT ON journal_manifests WHEN NEW.london_date IS NULL BEGIN SELECT RAISE(ABORT, 'a journal row needs its key: journal_manifests'); END;
