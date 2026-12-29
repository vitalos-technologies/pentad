-- Migration 0008: a quantity is a number above zero, or the row is refused. Code says so first (docs/33-risk-gate.md);
-- this is the last word. Plain decimal text with at most nine places, as packages/core writes it: no sign, no exponent.
CREATE TRIGGER proposals_qty BEFORE INSERT ON proposals
WHEN NEW.qty GLOB '*[^0-9.]*' OR NEW.qty NOT GLOB '[0-9]*' OR NEW.qty GLOB '*.' OR NEW.qty GLOB '*.*.*' OR NEW.qty NOT GLOB '*[1-9]*'
  OR (instr(NEW.qty, '.') > 0 AND length(NEW.qty) - instr(NEW.qty, '.') > 9)
BEGIN SELECT RAISE(ABORT, 'quantity refused: proposals'); END;

CREATE TRIGGER orders_qty BEFORE INSERT ON orders
WHEN NEW.qty GLOB '*[^0-9.]*' OR NEW.qty NOT GLOB '[0-9]*' OR NEW.qty GLOB '*.' OR NEW.qty GLOB '*.*.*' OR NEW.qty NOT GLOB '*[1-9]*'
  OR (instr(NEW.qty, '.') > 0 AND length(NEW.qty) - instr(NEW.qty, '.') > 9)
BEGIN SELECT RAISE(ABORT, 'quantity refused: orders'); END;

CREATE TRIGGER fills_qty BEFORE INSERT ON fills
WHEN NEW.qty GLOB '*[^0-9.]*' OR NEW.qty NOT GLOB '[0-9]*' OR NEW.qty GLOB '*.' OR NEW.qty GLOB '*.*.*' OR NEW.qty NOT GLOB '*[1-9]*'
  OR (instr(NEW.qty, '.') > 0 AND length(NEW.qty) - instr(NEW.qty, '.') > 9)
BEGIN SELECT RAISE(ABORT, 'quantity refused: fills'); END;
