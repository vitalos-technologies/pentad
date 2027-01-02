// JRN-002: for each table of the journal, which of its rows say neither what made them nor which versions did. A run holds the versions,
// so whatever points at one, itself or through what it belongs to, has them.
const none = (table: string, column: string): string => `NOT EXISTS (SELECT 1 FROM ${table} p WHERE p.id = t.${column})`;
const RUN = none('runs', 'run_id'), empty = (...columns: string[]): string => columns.map(c => `COALESCE(t.${c}, '') = ''`).join(' OR ');

export const WITHOUT_CAUSE: Record<string, string> = {
  // The versions themselves. Where nobody was asked there is no sheet, and the reason stands in words.
  runs: empty('universe_version', 'rules_hash', 'prompt_version'), agent_calls: `${RUN} OR ${empty('model', 'prompt_version')} OR (t.sheet_hash = '' AND COALESCE(t.reject_reason, '') = '')`, trial_segments: `t.baseline_json NOT LIKE '%"rules":%' OR ${empty('reason')}`,
  // Of a run. A day whose run could not start has its word under the run's own id, and no more than that; a round over the orders is no run and has its name.
  // "No data" is code's own word when there is nothing to ask about.
  run_events: `${RUN} AND NOT (t.run_id LIKE 'daily-%' AND t.status = 'failed')`, job_runs: "t.run_id IS NULL AND t.step NOT IN ('round', 'reconcile', 'start')",
  fact_sheets: RUN, verdicts: `${RUN} OR (t.check_name <> 'technicals' AND NOT (t.agent_call_id IS NULL AND t.label = 'No data') AND ${none('agent_calls', 'agent_call_id')})`, candidates: RUN, calls: RUN, rejected_actions: RUN, value_corrections: RUN, proposals: `${RUN} OR ${none('calls', 'call_id')}`,
  publications: none('runs', 'id'), value_lines: none('runs', 'id'),
  // Of a proposal, an order or a call.
  proposal_events: none('proposals', 'proposal_id'), risk_reviews: none('proposals', 'proposal_id'), order_events: none('orders', 'order_id'), fills: none('orders', 'order_id'),
  orders: `t.purpose <> 'external' AND ${none('proposals', 'proposal_id')} AND ${none('orders', 'parent_order_id')}`,
  // With the band and the days it was measured by, because a later run than the call's gives it.
  grades: `(${none('calls', 'subject_id')} AND ${none('verdicts', 'subject_id')}) OR t.band_bps IS NULL OR t.horizon_days IS NULL`,
  // Named in words, or by the figures it rests on.
  owner_actions: empty('action'), external_events: empty('kind'), equity_snapshots: empty('reason'), switch_events: empty('cause'), incidents: empty('kind', 'about'), incident_ends: none('incidents', 'incident_id'), loss_days: 't.baseline_cents IS NULL OR t.value_cents IS NULL',
  listed_splits: empty('kind', 'fetched_at'), listed_events: empty('kind', 'provider_id'),
  saved_lists: empty('list_id'), limit_changes: empty('kind', 'counts_from'), passkeys: empty('host'), passkey_challenges: empty('purpose'), passkey_questions: empty('purpose'), passkey_codes: 't.generation IS NULL', passkey_uses: `${none('passkey_challenges', 'challenge_id')} AND ${none('passkey_questions', 'challenge_id')}`,
  passkey_removals: none('passkeys', 'passkey_id'), passkey_codes_typed: none('passkey_codes', 'code_id'), passkey_resets: none('passkey_codes', 'code_id'), passkey_reset_cancels: none('passkey_resets', 'reset_id'),
};

/** Every table that has such rows, with how many; and which tables had a row to look at. */
export async function withoutCause(db: D1Database): Promise<{ lost: Record<string, number>; seen: string[] }> {
  const lost: Record<string, number> = {}, seen: string[] = [];
  for (const [table, bad] of Object.entries(WITHOUT_CAUSE)) {
    const row = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(${bad}), 0) AS bad FROM ${table} t`).first<{ n: number; bad: number }>();
    if (row!.n) seen.push(table);
    if (row!.bad) lost[table] = row!.bad;
  }
  return { lost, seen };
}
