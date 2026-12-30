// The replay's report: results beside buy and hold, what followed the chase guard, and how other limits would have done.
// It goes to R2, never into this public repository (ADR-013). Pure: the caller stores it (BigInt values become text).
import { changeBps } from './discover.ts';
import { checkBooks, prepareReplay, runReplay, type ReplayHistory, type ReplayInput, type ReplayLimits, type ReplayRun } from './replay.ts';
import { basketValueCents, equalBasket, maxDrawdownBps, sinceStartBps } from './scorecard.ts';

/** Sessions looked ahead, for "what followed". Used only after the run, never by it. */
const AFTER = 5;

/** The history gate's own floor (`history_coverage_min_pct` in gates/phase-1.yaml). Below it no figure of a report may be used. */
export const COVERAGE_MIN_PCT = 95;

/** What the replay had prices for. A holding whose prices stop keeps its last one, so the books balance and only this tells. */
export interface Coverage {
  /** Every name asked for, those left out included. */
  names: number;
  /** Of all names on all sessions, how many had a fresh price and enough history to be judged. Whole percent, rounded down. */
  judgedPct: number;
  usable: boolean;
  /** Names that could not be judged on any session. */
  neverJudged: string[];
  /** Sessions on which a name was held without a price for the day. Its value is then the last one known. */
  heldWithoutPrice: { symbol: string; sessions: number }[];
}

export interface Followed { /** Cases with enough later sessions to say. */ cases: number; rose: number; averageBps: bigint | null }
export interface ReplayResult { sinceStartBps: bigint; maxDrawdownBps: bigint; trades: number; stopsHit: number; feesCents: bigint }
export interface ComparisonRow extends ReplayResult {
  /** Basis points for the two limits; sessions for the wait after a stop. */
  setting: number;
  /** True for the rule in force today. */
  current: boolean;
  /** Result less the current setting's, in basis points of the starting cash. */
  differenceBps: bigint;
  buysStoppedDays: number;
  /** What buy and hold did in the five sessions after each day on which buys stopped. */
  marketAfterBuysStopped: Followed;
}
export interface ReplayReport {
  from: string;
  to: string;
  sessions: number;
  /** To be read before any result. */
  coverage: Coverage;
  result: ReplayResult;
  benchmark: { sinceStartBps: bigint; maxDrawdownBps: bigint; /** Members with no price on the first day, so not in the basket. */ leftOut: string[] };
  /** One point per session. */
  line: { date: string; valueCents: bigint; benchmarkCents: bigint }[];
  chaseGuard: { fired: number; followed: Followed };
  blocked: { check: string; times: number }[];
  notFilled: number;
  /** Coin buys the live check on the last trade would have refused at send, and what the other rule would have refused. */
  coinSends: { orders: number; refused: number; /** Refused although the coin had become cheaper. */ refusedCheaper: number; refusedByAlternative: number };
  dailyLossLimits: ComparisonRow[];
  stopLosses: ComparisonRow[];
  /** Sessions to wait before a name sold by its stop can be bought again. */
  stopWaits: ComparisonRow[];
  /** Empty when the books balance on every day. */
  bookProblems: string[];
  notes: string[];
}

/** The first four are the limits to know before reading any figure. */
export const REPLAY_NOTES: readonly string[] = [
  'This is a replay of the past by the rules of today. It does not say what is going to happen.',
  'With no Fundamentals or Sentiment, a name in a rising trend is bought and a held name whose trend fails is sold. The live rules need two checks to agree.',
  'The count of refused coin buys compares each limit with the price 24 hours after the one it was set from. A real approval usually comes sooner, so the true count would be lower. The replay itself sends every order.',
  'A name sold by its stop can be bought again the same evening if its trend still passes, because no rule sets a waiting time. One table shows what waiting would have done.',
  'This replay covers the code-only rules: the trend check, sizing, the pre-checks, the risk gate and stops. The AI agents are not replayed, because a model may already know what happened next. Their worth is measured only on fresh paper days.',
  "Today's universe is applied to the past. That favours companies that did well since, for Pentad and for buy and hold alike, so both results look better than they would have been.",
  'Every proposal counts as approved. Fills are worked out from daily bars: a buy fills at the open when that is within its limit, else only if the price trades below the limit; a stop fills at its price, or at the open when the day opens below it.',
  "A coin's bar runs past the evening run, so before the run only its open counts, and a coin buy fills at the open or not at all. A coin's stop is a stop-limit 1% below the stop: it is taken to sell at that limit. In a fast fall the real sale could be lower.",
  'A loss during a day is seen only at its evening run, so buys that filled earlier that day stand. The kill switch is taken as off throughout.',
  "No company's own word to the SEC is replayed. The live rules buy no share for some days after a filing about bankruptcy, accounts that can't be relied on or a delisting.",
  'Coins are judged on the last completed UTC day. Their live orders use a fresh price, which daily bars cannot give.',
  'Trades are charged the cost model in the evaluation protocol. Buy and hold is not charged.',
];

export function replayCoverage(history: ReplayHistory, run: Pick<ReplayRun, 'days'>): Coverage {
  const { members, leftOut = [] } = history.input;
  const sessions = history.days.filter(d => d.isSession);
  const judged = new Map(members.map(({ symbol }) => [symbol, sessions.filter(d => { const e = d.evening.get(symbol); return e?.fresh === true && e.signal !== 'none'; }).length]));
  const without = new Map<string, number>();
  run.days.forEach((day, k) => {
    for (const { symbol } of day.positions) if (sessions[k]!.evening.get(symbol)?.fresh !== true) without.set(symbol, (without.get(symbol) ?? 0) + 1);
  });
  const names = members.length + leftOut.length;
  const done = [...judged.values()].reduce((a, b) => a + b, 0), all = names * sessions.length;
  return {
    names, judgedPct: Math.floor((100 * done) / all), usable: 100 * done >= COVERAGE_MIN_PCT * all,
    neverJudged: [...leftOut, ...[...judged].filter(([, n]) => n === 0).map(([symbol]) => symbol)].sort(),
    heldWithoutPrice: [...without].map(([symbol, n]) => ({ symbol, sessions: n })).sort((a, b) => (a.symbol < b.symbol ? -1 : 1)),
  };
}

export function followed(moves: readonly (bigint | null)[]): Followed {
  const known = moves.filter(m => m !== null);
  const sum = known.reduce((a, b) => a + b, 0n);
  return { cases: known.length, rose: known.filter(m => m > 0n).length, averageBps: known.length === 0 ? null : sum / BigInt(known.length) };
}

/**
 * Today's rule refuses a buy when its limit is more than LIMIT_SANITY_PCT from the last trade, either way. The other rule
 * put to the Owner refuses only when the last trade is above the limit, or more than 5% below it.
 */
export function coinSendCounts(run: Pick<ReplayRun, 'coinSends'>, limitSanityBps: bigint): ReplayReport['coinSends'] {
  const refused = run.coinSends.filter(({ limitPrice, lastTrade }) => {
    const gap = limitPrice - lastTrade;
    return (gap < 0n ? -gap : gap) * 10_000n > limitSanityBps * lastTrade;
  });
  return {
    orders: run.coinSends.length, refused: refused.length, refusedCheaper: refused.filter(s => s.lastTrade < s.limitPrice).length,
    refusedByAlternative: run.coinSends.filter(s => s.lastTrade > s.limitPrice || s.lastTrade * 100n < s.limitPrice * 95n).length,
  };
}

const result = (run: ReplayRun, startingCashCents: bigint): ReplayResult => {
  const values = [startingCashCents, ...run.days.map(d => d.valueCents)];
  return {
    sinceStartBps: sinceStartBps(values.at(-1)!, startingCashCents), maxDrawdownBps: maxDrawdownBps(values), trades: run.trades.length,
    stopsHit: run.trades.filter(t => t.why === 'stop').length, feesCents: run.trades.reduce((sum, t) => sum + t.feeCents, 0n),
  };
};

function compare(history: ReplayHistory, settings: readonly number[], current: number, vary: (setting: number) => ReplayLimits, base: ReplayRun, market: readonly bigint[]): ComparisonRow[] {
  const { startingCashCents } = history.input;
  const baseline = result(base, startingCashCents);
  return settings.map(setting => {
    const run = setting === current ? base : runReplay(history, vary(setting));
    const r = result(run, startingCashCents);
    const stopped = run.days.flatMap((d, k) => (d.buysStopped ? [changeBps(market[k + AFTER], market[k])] : []));
    return {
      ...r, setting, current: setting === current, differenceBps: r.sinceStartBps - baseline.sinceStartBps, buysStoppedDays: stopped.length,
      marketAfterBuysStopped: followed(stopped),
    };
  });
}

export function replayReport(input: ReplayInput, tables = { dailyLossBps: [200, 300, 400], stopLossBps: [800, 1000, 1200], stopWaitSessions: [0, 5, 20] }): ReplayReport {
  const history = prepareReplay(input);
  const run = runReplay(history);
  const sessions = history.days.filter(d => d.isSession);
  const first = sessions[0]!;
  const basket = equalBasket(input.startingCashCents, input.members.flatMap(m => (first.marks.has(m.symbol) ? [{ symbol: m.symbol, price: first.marks.get(m.symbol)! }] : [])));
  const market = sessions.map(d => basketValueCents(basket, d.marks));

  const at = new Map(sessions.map((d, k) => [d.date, k]));
  // The guard also fires for coins on days the US market is closed; those count from the next session.
  const sessionFrom = (date: string): number => at.get(date) ?? sessions.findIndex(d => d.date > date);
  const guardMoves = run.guarded.map(({ date, symbol }) => {
    const k = sessionFrom(date);
    return changeBps(sessions[k + AFTER]?.marks.get(symbol), sessions[k]!.marks.get(symbol));
  });

  const blocked = new Map<string, number>();
  for (const check of run.blocked.flatMap(b => b.checks)) blocked.set(check, (blocked.get(check) ?? 0) + 1);

  const coverage = replayCoverage(history, run);
  return {
    coverage, from: first.date, to: sessions.at(-1)!.date, sessions: sessions.length,
    result: result(run, input.startingCashCents),
    benchmark: {
      sinceStartBps: sinceStartBps(market.at(-1)!, input.startingCashCents), maxDrawdownBps: maxDrawdownBps(market),
      leftOut: input.members.filter(m => !first.marks.has(m.symbol)).map(m => m.symbol),
    },
    line: run.days.map((d, k) => ({ date: d.date, valueCents: d.valueCents, benchmarkCents: market[k]! })),
    chaseGuard: { fired: run.guarded.length, followed: followed(guardMoves) },
    blocked: [...blocked].map(([check, times]) => ({ check, times })).sort((a, b) => b.times - a.times || (a.check < b.check ? -1 : 1)),
    notFilled: run.notFilled.length,
    coinSends: coinSendCounts(run, input.rules.limitSanityBps),
    dailyLossLimits: compare(history, tables.dailyLossBps, Number(input.rules.limits.dailyLossLimitBps), bps => ({ dailyLossLimitBps: BigInt(bps) }), run, market),
    stopLosses: compare(history, tables.stopLossBps, Number(input.rules.limits.stopLossBps), bps => ({ stopLossBps: BigInt(bps) }), run, market),
    stopWaits: compare(history, tables.stopWaitSessions, 0, stopWaitSessions => ({ stopWaitSessions }), run, market),
    bookProblems: checkBooks(run, input.startingCashCents),
    notes: [...(coverage.usable ? [] : [`Not usable: only ${coverage.judgedPct}% of the universe could be judged, and at least ${COVERAGE_MIN_PCT}% is needed. No figure here may be used.`]), ...REPLAY_NOTES],
  };
}
