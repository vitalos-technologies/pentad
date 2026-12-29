-- Migration 0015: indexes for what the screens and the broker's round look up by. These tables grow every day, and without
-- an index each look-up reads all of them.
CREATE INDEX idx_job_runs_run ON job_runs(run_id);
CREATE INDEX idx_proposals_time ON proposals(account_id, created_at);
CREATE INDEX idx_risk_reviews_proposal ON risk_reviews(proposal_id);
CREATE INDEX idx_fills_order ON fills(order_id);
