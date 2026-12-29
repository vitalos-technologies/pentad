-- Migration 0012: the passkey counts (ADR-018). Four locks in the database behind checks that the code makes already, the
-- recovery code that every new passkey brings, and room for what comes next: the reset and two more questions. A lock on a journal
-- table is never changed again, so these have to know of the reset from the start.
-- The code before: it confirms nothing, adds no passkey and turns nothing back on, because no broker is connected and the passkey
-- routes come with this file. Every lock here refuses only such a row, so everything else it writes still goes in.

-- ---------- questions for two more things ----------
-- 0007 allows four purposes and a journal table's rules are never rewritten, so what came after has a table of its own: taking
-- over the broker's figures (`terms_hash` is of the figures shown) and a new recovery code. Their routes come next.
CREATE TABLE passkey_questions (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, purpose TEXT NOT NULL CHECK (purpose IN ('accept','code')),
  terms_hash TEXT CHECK ((purpose = 'accept') = (terms_hash IS NOT NULL)), mode TEXT NOT NULL CHECK (mode IN ('paper','live')), host TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK (typeof(generation) = 'integer' AND generation > 0), expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TRIGGER passkey_questions_no_update BEFORE UPDATE ON passkey_questions BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_questions'); END;
CREATE TRIGGER passkey_questions_no_delete BEFORE DELETE ON passkey_questions BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_questions'); END;
CREATE TRIGGER passkey_questions_no_replace BEFORE INSERT ON passkey_questions WHEN EXISTS (SELECT 1 FROM passkey_questions WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_questions'); END;
CREATE TRIGGER passkey_questions_rowid AFTER INSERT ON passkey_questions WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_questions'); END;
-- ---------- the recovery code: journal, append-only by trigger ----------
-- Never the code, only its SHA-256. It is good for nothing until the Owner has typed it back, and then the one before it no longer counts.
CREATE TABLE passkey_codes (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, code_hash TEXT NOT NULL UNIQUE,
  generation INTEGER NOT NULL CHECK (typeof(generation) = 'integer' AND generation > 0), created_at TEXT NOT NULL
);
CREATE TABLE passkey_codes_typed (id TEXT PRIMARY KEY, code_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);

CREATE TRIGGER passkey_codes_no_update BEFORE UPDATE ON passkey_codes BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes'); END;
CREATE TRIGGER passkey_codes_no_delete BEFORE DELETE ON passkey_codes BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes'); END;
CREATE TRIGGER passkey_codes_no_replace BEFORE INSERT ON passkey_codes WHEN EXISTS (SELECT 1 FROM passkey_codes WHERE rowid = NEW.rowid OR id = NEW.id OR code_hash = NEW.code_hash) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes'); END;
CREATE TRIGGER passkey_codes_rowid AFTER INSERT ON passkey_codes WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes'); END;
CREATE TRIGGER passkey_codes_typed_no_update BEFORE UPDATE ON passkey_codes_typed BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes_typed'); END;
CREATE TRIGGER passkey_codes_typed_no_delete BEFORE DELETE ON passkey_codes_typed BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes_typed'); END;
CREATE TRIGGER passkey_codes_typed_no_replace BEFORE INSERT ON passkey_codes_typed WHEN EXISTS (SELECT 1 FROM passkey_codes_typed WHERE rowid = NEW.rowid OR id = NEW.id OR code_id = NEW.code_id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes_typed'); END;
CREATE TRIGGER passkey_codes_typed_rowid AFTER INSERT ON passkey_codes_typed WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_codes_typed'); END;

-- ---------- the reset (ADR-018, section 3): journal, append-only by trigger. Its routes come next. ----------
-- Asked for with a code that counts: of this account and generation, the one typed back last, and not used up. It is used up when a
-- passkey names its reset in `via`.
CREATE TABLE passkey_resets (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL, code_id TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK (typeof(generation) = 'integer' AND generation > 0), created_at TEXT NOT NULL
);
CREATE TABLE passkey_reset_cancels (id TEXT PRIMARY KEY, reset_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TRIGGER passkey_resets_no_update BEFORE UPDATE ON passkey_resets BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_resets'); END;
CREATE TRIGGER passkey_resets_no_delete BEFORE DELETE ON passkey_resets BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_resets'); END;
CREATE TRIGGER passkey_resets_no_replace BEFORE INSERT ON passkey_resets WHEN EXISTS (SELECT 1 FROM passkey_resets WHERE rowid = NEW.rowid OR id = NEW.id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_resets'); END;
CREATE TRIGGER passkey_resets_rowid AFTER INSERT ON passkey_resets WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_resets'); END;
CREATE TRIGGER passkey_reset_cancels_no_update BEFORE UPDATE ON passkey_reset_cancels BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_reset_cancels'); END;
CREATE TRIGGER passkey_reset_cancels_no_delete BEFORE DELETE ON passkey_reset_cancels BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_reset_cancels'); END;
CREATE TRIGGER passkey_reset_cancels_no_replace BEFORE INSERT ON passkey_reset_cancels WHEN EXISTS (SELECT 1 FROM passkey_reset_cancels WHERE rowid = NEW.rowid OR id = NEW.id OR reset_id = NEW.reset_id) BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_reset_cancels'); END;
CREATE TRIGGER passkey_reset_cancels_rowid AFTER INSERT ON passkey_reset_cancels WHEN NEW.rowid < 1 BEGIN SELECT RAISE(ABORT, 'journal is immutable: passkey_reset_cancels'); END;
CREATE TRIGGER passkey_resets_code BEFORE INSERT ON passkey_resets
WHEN NOT EXISTS (SELECT 1 FROM passkey_resets WHERE rowid = NEW.rowid OR id = NEW.id) AND (
  NEW.code_id IS NOT (SELECT c.id FROM passkey_codes_typed t JOIN passkey_codes c ON c.id = t.code_id WHERE c.account_id = NEW.account_id AND c.generation = NEW.generation ORDER BY t.rowid DESC LIMIT 1)
  OR EXISTS (SELECT 1 FROM passkeys k JOIN passkey_resets r ON r.id = k.via WHERE r.code_id = NEW.code_id)
) BEGIN SELECT RAISE(ABORT, 'reset refused: not the recovery code in force'); END;

-- ---------- a use of a passkey ----------
-- Every other lock relies on a use, so a use is only ever a true one: a question of ours and a passkey of the same account, host
-- and generation, the passkey not removed, and in time. A clash with an earlier row is for the guard of 0007 to refuse.
CREATE TRIGGER passkey_uses_true BEFORE INSERT ON passkey_uses
WHEN NOT EXISTS (SELECT 1 FROM passkey_uses WHERE rowid = NEW.rowid OR id = NEW.id OR challenge_id = NEW.challenge_id) AND NOT EXISTS (
  SELECT 1 FROM (SELECT id, account_id, host, generation, expires_at FROM passkey_challenges UNION ALL SELECT id, account_id, host, generation, expires_at FROM passkey_questions) c
  JOIN passkeys k ON k.account_id = c.account_id AND k.host = c.host AND k.generation = c.generation
  WHERE c.id = NEW.challenge_id AND k.id = NEW.passkey_id AND NEW.created_at <= c.expires_at
    AND NOT EXISTS (SELECT 1 FROM passkey_removals r WHERE r.passkey_id = k.id)
) BEGIN SELECT RAISE(ABORT, 'proof refused: not a passkey and a question that count together'); END;

-- ---------- another passkey ----------
-- Only with a proof given for adding one, in the same write, or by a reset that is open: between 24 and 48 hours after it was
-- asked for, not cancelled, of the generation in force, and with the code still in force: not used up, and
-- not replaced by one that was typed back since.
-- `via` is unique, so a proof allows one.
CREATE TRIGGER passkeys_via BEFORE INSERT ON passkeys
WHEN NEW.via IS NOT NULL AND NOT EXISTS (SELECT 1 FROM passkeys WHERE rowid = NEW.rowid OR id = NEW.id OR via = NEW.via) AND NOT EXISTS (
  SELECT 1 FROM passkey_uses u JOIN passkey_challenges c ON c.id = u.challenge_id
  WHERE c.id = NEW.via AND c.purpose = 'add' AND c.account_id = NEW.account_id AND c.host = NEW.host AND c.generation = NEW.generation AND u.created_at = NEW.created_at
) AND NOT EXISTS (
  SELECT 1 FROM passkey_resets r WHERE r.id = NEW.via AND r.account_id = NEW.account_id AND r.generation = NEW.generation
    AND unixepoch(NEW.created_at) - unixepoch(r.created_at) BETWEEN 86400 AND 172800 AND NOT EXISTS (SELECT 1 FROM passkey_reset_cancels c WHERE c.reset_id = r.id)
    AND NOT EXISTS (SELECT 1 FROM passkeys k JOIN passkey_resets q ON q.id = k.via WHERE q.code_id = r.code_id)
    AND r.code_id = (SELECT t.code_id FROM passkey_codes_typed t JOIN passkey_codes c ON c.id = t.code_id WHERE c.account_id = NEW.account_id AND c.generation = NEW.generation ORDER BY t.rowid DESC LIMIT 1)
) BEGIN SELECT RAISE(ABORT, 'passkey refused: no proof for adding one'); END;

-- ---------- a yes to an order ----------
-- The main rule of ADR-018: a proposal is confirmed only with a proof for that very proposal, used in the same write. A second
-- end is for the guard of 0004 to refuse.
CREATE TRIGGER proposal_events_proved BEFORE INSERT ON proposal_events
WHEN NEW.status = 'confirmed' AND NOT EXISTS (SELECT 1 FROM proposal_events e WHERE e.proposal_id = NEW.proposal_id AND e.status IN ('confirmed','skipped','expired')) AND NOT EXISTS (
  SELECT 1 FROM passkey_uses u JOIN passkey_challenges c ON c.id = u.challenge_id JOIN proposals p ON p.id = c.subject_id
  WHERE c.purpose = 'confirm' AND c.subject_id = NEW.proposal_id AND c.account_id = p.account_id AND c.mode = p.mode AND u.created_at = NEW.created_at
) BEGIN SELECT RAISE(ABORT, 'confirmation refused: no passkey proof for this proposal'); END;

-- An order is of its proposal's type as well (0007 compares the rest): a market order that kept the limit in its row would pass.
CREATE TRIGGER orders_type BEFORE INSERT ON orders WHEN NEW.purpose IN ('entry','exit')
  AND EXISTS (SELECT 1 FROM proposals p WHERE p.id = NEW.proposal_id AND NEW.order_type IS NOT p.order_type)
BEGIN SELECT RAISE(ABORT, 'order refused: not on the terms of its proposal'); END;
