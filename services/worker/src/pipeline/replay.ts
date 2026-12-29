// The code-only replay over stored history (ENG-080 to ENG-082), outside the evening run. The report holds performance
// results, so it goes to R2 and nowhere else: never into a log, a note or this public repository (ADR-013).
//
// Size, measured 29 Dec 2026 with made-up prices: 150 names, 500 to 700 days each, 280 sessions and every comparison table
// take 1.2 s of CPU and a JavaScript heap of 40 MB (32 is too little). A Worker has 128, so it runs as one step.
import config from '../../../../config/trading.json';
import { parseDecimal } from '@pentad/core/decimal';
import type { ReplayMember } from '@pentad/core/replay';
import { replayReport } from '@pentad/core/replay-report';
import { tradingRules } from '@pentad/core/rules';
import { singleStep } from '@pentad/core/sizing';
import type { Env } from '../env.ts';
import { barsAsOf, type StoredBar } from '../storage/bars.ts';
import { membersOfVersion } from '../storage/members.ts';
import { isWholeDay } from './bars.ts';
import type { StepResult } from './run.ts';

const RULES = tradingRules(config);
/** Closes a Pass or Fail needs (docs/40-data-spec.md DAT-010): the sessions before the first simulated one. */
const WARM_UP = 220;
const NAMES_A_QUERY = 25;

export interface ReplayRequest {
  /** Names the report's file. */
  id: string;
  /** Only rows fetched by then are read, so the same request always gives the same report. UTC. */
  asOf: string;
  /** Its members are simulated throughout. */
  universeVersion: string;
  /** US trading days, oldest first. The last one ends the replay. */
  sessions: readonly string[];
}

/** `make` is handed in only by the test that needs books which do not balance. */
export async function replayStep(env: Pick<Env, 'DB' | 'RAW'>, { id, asOf, universeVersion, sessions }: ReplayRequest, make = replayReport): Promise<StepResult & { sessions: number; key: string }> {
  const from = sessions[WARM_UP], last = sessions.at(-1);
  if (!from || !last) throw new Error(`a replay needs more than ${WARM_UP} sessions`);
  const members = await membersOfVersion(env.DB, universeVersion, []);
  if (!members.length) throw new Error(`there is no universe ${universeVersion}`);
  const ready: ReplayMember[] = [];
  const dropped: { name: string; why: string }[] = [];
  for (let k = 0; k < members.length; k += NAMES_A_QUERY) {
    const group = members.slice(k, k + NAMES_A_QUERY);
    const rows = new Map<string, StoredBar[]>(group.map(m => [m.symbol, []]));
    for (const b of await barsAsOf(env.DB, group.map(m => m.symbol), '1970-01-01', last, asOf)) rows.get(b.symbol)!.push(b);
    for (const m of group) {
      try {
        const coin = m.assetClass === 'crypto';
        // The share rule would turn the stop of a cheap coin into zero, so a coin with no step of its own is left out.
        if (coin && m.priceStep === null) throw new Error('no price step');
        const bars = rows.get(m.symbol)!.filter(b => isWholeDay(b)).map(b => ({ date: b.sessionDate, open: parseDecimal(b.open), high: parseDecimal(b.high), low: parseDecimal(b.low), close: parseDecimal(b.close) }));
        if (!bars.length) throw new Error('no prices');
        ready.push({ symbol: m.symbol, assetClass: m.assetClass, qtyStep: parseDecimal(m.qtyStep), priceSteps: coin ? singleStep(parseDecimal(m.priceStep!)) : RULES.sizing.sharePriceSteps, bars });
      } catch (error) {
        dropped.push({ name: m.symbol, why: error instanceof Error ? error.message : 'unreadable' });
      }
    }
  }

  const smallest = RULES.sizing.minOrderValueCents;
  const report = make({
    members: ready, leftOut: dropped.map(d => d.name), sessions, from, rules: RULES, startingCashCents: BigInt(config.trial.STARTING_CASH_USD) * 100n,
    // The replay has one smallest order for all: the larger, which is the strict side.
    minOrderValueCents: smallest.crypto > smallest.us_equity ? smallest.crypto : smallest.us_equity,
  });
  const lines = dropped.map(d => `${d.name}: ${d.why}`);
  const key = `reports/replay/${id}.json`;
  await env.RAW.put(key, JSON.stringify({ asOf, universeVersion, leftOut: lines, ...report }, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)), { httpMetadata: { contentType: 'application/json' } });
  // Kept first, so that what went wrong can be read; then an error, because no figure from these books may be used.
  if (report.bookProblems.length) throw new Error(`the replay's books do not balance on ${report.bookProblems.length} counts: see ${key}`);
  return { items: ready.length, dropped: dropped.length, costMicroUsd: 0, note: [...(report.coverage.usable ? [] : [`the report is not usable: only ${report.coverage.judgedPct}% of the universe could be judged`]), ...lines].join('; ') || null, sessions: report.sessions, key };
}
