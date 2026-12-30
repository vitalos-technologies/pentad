/** What the watchdog looks at (docs/70-ops-monitoring.md section 1), in the order it is shown. */
export const WATCHED = ['run', 'quality', 'orders', 'round', 'stops', 'reconciliation', 'providers', 'spend', 'journal', 'backups', 'live_version', 'money'] as const;
export type Watched = (typeof WATCHED)[number];
