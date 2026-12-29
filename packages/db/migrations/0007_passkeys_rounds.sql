-- Migration 0007: the passkey at "Confirm order" (ADR-018), one round over the orders at a time (docs/45-broker-spec.md
-- section 3), whether a proposal was made for paper or live, and five locks
-- in the database behind checks that the code makes already.

-- ---------- passkeys: journal, append-only by trigger ----------
-- `via` is the challenge that an older passkey signed to allow this one, and each allows one at most. Null for the very first.
-- `generation` is the number that stood in R2 when the row was made: a passkey or a challenge counts only while it still does.
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, host TEXT NOT NULL, public_key TEXT NOT NULL, name TEXT NOT NULL, via TEXT UNIQUE,
  generation INTEGER NOT NULL CHECK (typeof(generation) = 'integer' AND generation > 0), created_at TEXT NOT NULL
);
CREATE TABLE passkey_removals (id TEXT PRIMARY KEY, passkey_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
-- `id` is the challenge itself. `subject_id` is the proposal to confirm or the switch event to end; `terms_hash` is of the
-- figures that were on the screen.
CREATE TABLE passkey_challenges (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, purpose TEXT NOT NULL CHECK (purpose IN ('confirm','resume','add','make')),
  subject_id TEXT CHECK ((purpose IN ('confirm','resume')) = (subject_id IS NOT NULL)), terms_hash TEXT CHECK ((purpose = 'confirm') = (terms_hash IS NOT NULL)),
  mode TEXT NOT NULL CHECK (mode IN ('paper','live')), host TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK (typeof(generation) = 'integer' AND generation > 0), expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE passkey_uses (
  id TEXT PRIMARY KEY, challenge_id TEXT NOT NULL UNIQUE, passkey_id TEXT NOT NULL,
  sign_count INTEGER NOT NULL CHECK (typeof(sign_count) = 'integer' AND sign_count >= 0), created_at TEXT NOT NULL
);
CREATE INDEX idx_passkey_uses ON passkey_uses(passkey_id);

CREATE TRIGGER passkeys_no_update BEFORE UPDATE ON passkeys BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkeys'); END;
CREATE TRIGGER passkeys_no_delete BEFORE DELETE ON passkeys BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkeys'); END;
CREATE TRIGGER passkeys_no_replace BEFORE INSERT ON passkeys WHEN EXISTS (SELECT 1 FROM passkeys WHERE rowid = NEW.rowid OR id = NEW.id OR via = NEW.via) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkeys'); END;
CREATE TRIGGER passkeys_rowid AFTER INSERT ON passkeys WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkeys'); END;
CREATE TRIGGER passkey_challenges_no_update BEFORE UPDATE ON passkey_challenges BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_challenges'); END;
CREATE TRIGGER passkey_challenges_no_delete BEFORE DELETE ON passkey_challenges BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_challenges'); END;
CREATE TRIGGER passkey_challenges_no_replace BEFORE INSERT ON passkey_challenges WHEN EXISTS (SELECT 1 FROM passkey_challenges WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_challenges'); END;
CREATE TRIGGER passkey_challenges_rowid AFTER INSERT ON passkey_challenges WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_challenges'); END;
CREATE TRIGGER passkey_uses_no_update BEFORE UPDATE ON passkey_uses BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_uses'); END;
CREATE TRIGGER passkey_uses_no_delete BEFORE DELETE ON passkey_uses BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_uses'); END;
CREATE TRIGGER passkey_uses_no_replace BEFORE INSERT ON passkey_uses WHEN EXISTS (SELECT 1 FROM passkey_uses WHERE rowid = NEW.rowid OR id = NEW.id OR challenge_id = NEW.challenge_id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_uses'); END;
CREATE TRIGGER passkey_uses_rowid AFTER INSERT ON passkey_uses WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_uses'); END;
CREATE TRIGGER passkey_removals_no_update BEFORE UPDATE ON passkey_removals BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_removals'); END;
CREATE TRIGGER passkey_removals_no_delete BEFORE DELETE ON passkey_removals BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_removals'); END;
CREATE TRIGGER passkey_removals_no_replace BEFORE INSERT ON passkey_removals WHEN EXISTS (SELECT 1 FROM passkey_removals WHERE rowid = NEW.rowid OR id = NEW.id OR passkey_id = NEW.passkey_id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_removals'); END;
CREATE TRIGGER passkey_removals_rowid AFTER INSERT ON passkey_removals WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_removals'); END;

-- Held by the database as well as by code: only an account that never had a passkey makes one without a proof. A removed one
-- stays in the table, so removing them all does not open that door again.
CREATE TRIGGER passkeys_first BEFORE INSERT ON passkeys WHEN NEW.via IS NULL AND EXISTS (SELECT 1 FROM passkeys WHERE account_id = NEW.account_id)
BEGIN SELECT RAISE(ABORT, 'passkey refused: this account has had one'); END;

-- ---------- one round at a time: a working table, one row an account, changed by every round ----------
CREATE TABLE broker_rounds (account_id TEXT PRIMARY KEY, started_at TEXT NOT NULL, ended_at TEXT, good_at TEXT);

-- ---------- proposals: paper or live ----------
-- A proposal made in one mode is never approved in the other. A new column can only be nullable (DBS-006), so a trigger asks
-- for it. No CHECK: adding one tests every old row again. Confirm sends only what equals the mode in use, so another word never passes.
ALTER TABLE proposals ADD COLUMN mode TEXT;
CREATE TRIGGER proposals_mode BEFORE INSERT ON proposals WHEN NEW.mode IS NULL BEGIN SELECT RAISE(ABORT, 'proposal refused: paper or live?'); END;

-- ---------- the second lock on orders, confirmations and the kill switch ----------
-- These stand beside the guards of 0004, which stay as they are.
-- An order from a proposal is that proposal: the same quantity to the letter, prices, highest cost, and paper or live. An old
-- proposal without a mode never becomes an order.
CREATE TRIGGER orders_terms BEFORE INSERT ON orders WHEN NEW.purpose IN ('entry','exit') AND EXISTS (
  SELECT 1 FROM proposals p WHERE p.id = NEW.proposal_id AND NOT (NEW.qty IS p.qty AND typeof(NEW.qty) = typeof(p.qty)
    AND NEW.limit_price IS p.limit_price AND NEW.stop_price IS p.stop_price AND NEW.max_cost_cents IS p.max_cost_cents AND NEW.mode IS p.mode)
) BEGIN SELECT RAISE(ABORT, 'order refused: not on the terms of its proposal'); END;
-- A yes follows an approval, and nothing in between. A second end is for the guard of 0004 to refuse.
CREATE TRIGGER proposal_events_approved_first BEFORE INSERT ON proposal_events WHEN NEW.status = 'confirmed'
  AND (SELECT e.status FROM proposal_events e WHERE e.proposal_id = NEW.proposal_id ORDER BY e.rowid DESC LIMIT 1) IS NOT 'approved'
  AND NOT EXISTS (SELECT 1 FROM proposal_events e WHERE e.proposal_id = NEW.proposal_id AND e.status IN ('confirmed','skipped','expired'))
BEGIN SELECT RAISE(ABORT, 'confirmation refused: this proposal was not approved last'); END;
-- Trading resumes only with the Owner's passkey, given for the very stop that is in force (ADR-018, section 1, point 8).
CREATE TRIGGER switch_off_proved BEFORE INSERT ON switch_events WHEN NEW.state = 'off' AND NOT EXISTS (SELECT 1 FROM switch_events WHERE id = NEW.id) AND NOT EXISTS (
  SELECT 1 FROM passkey_uses u JOIN passkey_challenges c ON c.id = u.challenge_id
  WHERE c.purpose = 'resume' AND c.account_id = NEW.account_id
    AND c.subject_id = (SELECT s.id FROM switch_events s WHERE s.account_id = NEW.account_id ORDER BY s.rowid DESC LIMIT 1)
) BEGIN SELECT RAISE(ABORT, 'resume refused: no passkey proof for the stop in force'); END;

-- ---------- ai_spend: a call's cost cannot be made to vanish ----------
-- Only `settled_micro` and `settled_at` ever change; 0005 already lets the first be set once.
CREATE TRIGGER ai_spend_no_delete BEFORE DELETE ON ai_spend BEGIN SELECT RAISE(ABORT, 'ai_spend rows stay'); END;
CREATE TRIGGER ai_spend_no_change BEFORE UPDATE OF id, london_date, model, reserved_micro, created_at ON ai_spend BEGIN SELECT RAISE(ABORT, 'ai_spend keeps what was reserved'); END;
CREATE TRIGGER ai_spend_no_replace BEFORE INSERT ON ai_spend WHEN EXISTS (SELECT 1 FROM ai_spend WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'ai_spend has this call already'); END;
