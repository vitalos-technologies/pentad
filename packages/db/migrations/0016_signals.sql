-- Migration 0016: how each thing that is watched stands (OPS-001, OPS-002). One row a signal, written over at every look: it
-- is no journal. `about` is what the last answer was worked out from, so that nothing is counted again while that is the same.
CREATE TABLE signals (
  name TEXT PRIMARY KEY, state TEXT NOT NULL CHECK (state IN ('ok','bad','off','unknown')), since TEXT NOT NULL,
  about TEXT, checked_at TEXT NOT NULL
);
