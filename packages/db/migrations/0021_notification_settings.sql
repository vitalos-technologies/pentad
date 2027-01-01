-- Migration 0021: which kinds of message the Owner does not want on the phone, and the hours in which they wait (APP-242).
-- The code before does not know this table and sends as it did: nothing is muted for it. A row changes only what may be muted: that list is in
-- the code (services/worker/src/storage/notice-groups.ts), and no row here can add to it.

-- `muted` names groups of that list, as JSON: '["proposals"]'. A name that the code doesn't know mutes nothing. The hours are UK time, 'HH:MM',
-- both or none; from 22:00 until 07:00 goes over midnight.
CREATE TABLE notification_settings (
  account_id TEXT PRIMARY KEY, muted TEXT NOT NULL CHECK (json_valid(muted) AND json_type(muted) = 'array'),
  quiet_from TEXT CHECK (quiet_from GLOB '[0-2][0-9]:[0-5][0-9]' AND quiet_from < '24:00'), quiet_to TEXT CHECK (quiet_to GLOB '[0-2][0-9]:[0-5][0-9]' AND quiet_to < '24:00'), updated_at TEXT NOT NULL,
  CHECK ((quiet_from IS NULL) = (quiet_to IS NULL)), CHECK (quiet_from IS NULL OR quiet_from <> quiet_to)
);
