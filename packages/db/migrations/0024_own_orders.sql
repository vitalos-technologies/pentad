-- Migration 0024: an order that the Owner starts (ADR-031, ADR-036). `origin` is 'owner', or empty for a proposal from a run, as every
-- row before this one is. Its run and call can't be empty, so both hold 'owner:' and the id of what the Owner did.
-- The code before: writes a proposal only after the row of its run and without `origin`, and its call in the same batch, so a yes finds both.
ALTER TABLE proposals ADD COLUMN origin TEXT;

-- The mark and what stands in place of the run agree, or the row is refused. An own order names one action of the Owner on this account for this very
-- name and side, of the same moment, used once, and it is on paper. One from a run names a run that is there, and can't pass for the Owner's. Its call is
-- not asked for here: an evening writes its proposals before its calls, in one batch. A row that is there already is left to the journal's own guard (0003).
CREATE TRIGGER proposals_origin BEFORE INSERT ON proposals WHEN NOT EXISTS (SELECT 1 FROM proposals WHERE rowid = NEW.rowid OR id = NEW.id) AND NOT CASE
  WHEN NEW.origin IS NULL THEN lower(substr(NEW.run_id, 1, 6)) <> 'owner:' AND lower(substr(NEW.call_id, 1, 6)) <> 'owner:' AND EXISTS (SELECT 1 FROM runs r WHERE r.id = NEW.run_id AND r.account_id = NEW.account_id)
  WHEN NEW.origin = 'owner' THEN NEW.mode IS 'paper' AND substr(NEW.run_id, 1, 6) = 'owner:' AND NEW.call_id = NEW.run_id
    AND EXISTS (SELECT 1 FROM owner_actions a WHERE a.id = substr(NEW.run_id, 7) AND a.account_id = NEW.account_id AND a.action = CASE NEW.side WHEN 'sell' THEN 'sell_by_hand' WHEN 'buy' THEN 'buy_by_hand' END
      AND a.subject_kind = 'asset' AND a.subject_id = NEW.symbol AND a.created_at = NEW.created_at)
    AND NOT EXISTS (SELECT 1 FROM proposals p WHERE p.run_id = NEW.run_id)
  ELSE 0 END
BEGIN SELECT RAISE(ABORT, 'proposal refused: where it comes from does not hold'); END;

-- By the time the Owner says yes, the call behind a proposal from a run is there, and says the same.
CREATE TRIGGER proposal_events_called BEFORE INSERT ON proposal_events WHEN NEW.status = 'confirmed' AND EXISTS (
  SELECT 1 FROM proposals p WHERE p.id = NEW.proposal_id AND p.origin IS NULL
    AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = p.call_id AND c.run_id = p.run_id AND c.account_id = p.account_id AND c.symbol = p.symbol AND c.action = p.side)
) BEGIN SELECT RAISE(ABORT, 'confirmation refused: no call behind this proposal'); END;

-- An own order is approved and confirmed within ten minutes of being made, or not at all: its price is from then. Half a second is for rounding, and a time that is none is never in time.
CREATE TRIGGER proposal_events_own_in_time BEFORE INSERT ON proposal_events WHEN NEW.status IN ('approved', 'confirmed') AND EXISTS (
  SELECT 1 FROM proposals p WHERE p.id = NEW.proposal_id AND p.origin = 'owner' AND NOT COALESCE((julianday(NEW.created_at) - julianday(p.created_at)) * 86400 BETWEEN -0.5 AND 600.5, 0)
) BEGIN SELECT RAISE(ABORT, 'confirmation refused: an own order lasts ten minutes'); END;
