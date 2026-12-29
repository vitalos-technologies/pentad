// What code does with the Portfolio manager's answer (docs/30-engine-spec.md section 6). The answer has already passed
// its schema and text validators; this decides what each decision may become. Nothing here can widen a limit.

export interface ManagerDecision {
  symbol: string;
  action: 'buy' | 'hold' | 'sell';
  weight_pct?: number | null;
  reason: string;
  cited?: readonly string[];
}

export interface ManagerRules {
  /** MIN_POSITION_PCT, MAX_PROPOSED_POSITION_PCT and DEFAULT_POSITION_PCT in basis points. */
  minWeightBps: bigint;
  maxWeightBps: bigint;
  defaultWeightBps: bigint;
  /** MAX_NEW_TRADES_PER_DAY. */
  maxNewTradesPerDay: number;
}

export interface ManagerCall {
  symbol: string;
  action: 'buy' | 'hold' | 'sell';
  /** For a buy, inside the allowed range; null otherwise. */
  weightBps: bigint | null;
  reason: string;
  cited: readonly string[];
  held: boolean;
  /** Why the call is not going forward as given, or that code filled it in. */
  note: string | null;
  /** True when the call goes on to sizing, the pre-checks and the risk gate. */
  forward: boolean;
}

export interface ManagerOutcome {
  /** One per name, in the manager's order; held names it left out come last, by symbol. */
  calls: ManagerCall[];
  /** For `rejected_actions`: what the manager asked for and may not have. */
  rejected: { symbol: string; action: string; reason: string }[];
}

function weight(pct: unknown, r: ManagerRules): { weightBps: bigint; note: string | null } {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return { weightBps: r.defaultWeightBps, note: 'no size given: default used' };
  const bps = BigInt(Math.round(pct * 100));
  if (bps < r.minWeightBps) return { weightBps: r.minWeightBps, note: 'size raised to the minimum' };
  if (bps > r.maxWeightBps) return { weightBps: r.maxWeightBps, note: 'size cut to the maximum' };
  return { weightBps: bps, note: null };
}

/** `shortlist` is what the manager was shown. An answer that failed as a whole is an empty list: every held name holds. */
export function applyDecisions(decisions: readonly ManagerDecision[], shortlist: readonly { symbol: string; held: boolean; eligible: boolean }[], r: ManagerRules): ManagerOutcome {
  const shown = new Map(shortlist.map(s => [s.symbol, s]));
  const times = new Map<string, number>();
  for (const d of decisions) times.set(d.symbol, (times.get(d.symbol) ?? 0) + 1);

  const calls: ManagerCall[] = [];
  const rejected: ManagerOutcome['rejected'] = [];
  let buys = 0;
  for (const d of decisions) {
    const name = shown.get(d.symbol);
    const reject = (reason: string): void => { rejected.push({ symbol: d.symbol, action: d.action, reason }); };
    // Two decisions on one name cannot both be meant, and code does not choose between them.
    if (!name) { reject('not on the shortlist'); continue; }
    if (times.get(d.symbol)! > 1) { reject('more than one decision for this name'); continue; }
    const call: ManagerCall = { symbol: d.symbol, action: d.action, weightBps: null, reason: d.reason, cited: d.cited ?? [], held: name.held, note: null, forward: false };
    if (d.action === 'buy') {
      Object.assign(call, weight(d.weight_pct, r));
      if (name.held || !name.eligible) {
        call.note = name.held ? 'already held' : 'not eligible to buy';
        reject(call.note);
      } else if (buys >= r.maxNewTradesPerDay) {
        call.note = 'over the daily limit';
      } else {
        buys++;
        call.forward = true;
      }
    } else if (d.action === 'sell') {
      call.forward = name.held;
      if (!name.held) call.note = 'not held: nothing to sell'; // a view only
    } else if ((d.action as string) !== 'hold') { // the schema should have caught it; this is the last look
      reject('not a buy, hold or sell');
      continue;
    }
    calls.push(call);
  }

  const decided = new Set(calls.map(c => c.symbol));
  const missing = shortlist.filter(s => s.held && !decided.has(s.symbol)).map(s => s.symbol).sort();
  for (const symbol of missing) {
    calls.push({ symbol, action: 'hold', weightBps: null, reason: 'No usable decision from the manager.', cited: [], held: true, note: 'no decision: held by default', forward: false });
  }
  return { calls, rejected };
}
