-- Migration 0017: the state of a run as a view (DBS-005), and a correction that names the row it corrects (JRN-004).

-- One row for each run that has an event: the one written last, by rowid. Nothing is written after an end (run/end.ts); if it
-- ever were, the run counts as not finished, and buys that waited for it stay stopped (RSK-025). A run that could not open
-- has events and no row in `runs`, and is here all the same.
CREATE INDEX idx_run_events_run ON run_events(run_id);
CREATE VIEW v_run_status AS
SELECT e.run_id, e.status, e.note, (SELECT MIN(f.created_at) FROM run_events f WHERE f.run_id = e.run_id) AS started, e.created_at AS since
FROM run_events e
WHERE e.rowid = (SELECT MAX(x.rowid) FROM run_events x WHERE x.run_id = e.run_id);

-- The account's own close (equity_snapshots.id) that the correction is counted beside. Empty in the rows from before, which
-- say by their day and account which close it is.
ALTER TABLE value_corrections ADD COLUMN corrects TEXT;
