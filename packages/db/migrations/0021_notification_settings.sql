-- Migration 0021: which kinds of message the Owner does not want on the phone (APP-242).
-- The code before does not know this table and sends as it did: nothing is muted for it. A row changes only what may be muted: that list is in
-- the code (services/worker/src/storage/notice-groups.ts), and no row here can add to it. The quiet hours are one set for every message and stand
-- where they have stood since migration 0027, in intel_quiet_hours.

-- `muted` names groups of that list, as JSON: '["proposals"]'. A name that the code doesn't know mutes nothing.
CREATE TABLE notification_settings (
  account_id TEXT PRIMARY KEY NOT NULL, muted TEXT NOT NULL CHECK (json_valid(muted) AND json_type(muted) = 'array'), updated_at TEXT NOT NULL
);
