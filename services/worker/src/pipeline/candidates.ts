// Step 3: who may be bought today, in what order, and what the manager sees (ENG-040 to ENG-043). The rules are
// packages/core/candidates; this gathers what they need and stores the answer.
import config from '../../../../config/trading.json';
import { roseTooFast, shortlist, assess, type NameState } from '@pentad/core/candidates';
import { parseDecimal } from '@pentad/core/decimal';
import { EVENTS_NOT_READ, NEWS_NOT_READ, OLDER_NEWS_NOT_READ, eventStop } from '@pentad/core/events';
import { tradingRules } from '@pentad/core/rules';
import { hidesAWarning } from '@pentad/core/signals';
import type { Signal } from '@pentad/core/technicals';
import type { Broker } from '../broker/broker.ts';
import type { Env } from '../env.ts';
import { eventFilingsAsOf } from '../storage/company.ts';
import { pinsOfRun } from '../storage/names.ts';
import { addDays } from '../run/collect.ts';
import { closesOf } from './bars.ts';
import { newsNotRead, newsStops } from './newsbrake.ts';
import { heldSymbols, orderedSymbols, positionSymbols } from './state.ts';
import { membersOf, sessionOf, type Run, type StepResult } from './run.ts';

const RULES = tradingRules(config);

interface VerdictRow { symbol: string; check_name: 'fundamentals' | 'sentiment' | 'technicals'; signal: Signal; score: number | null; bullish_pct: number | null; above_200d_pct: string | null; todays: number }

/**
 * A verdict of the AI agents counts for a new buy only when its call proves that it is today's: a call of this run, for this
 * name and this check, that was answered, or reused because nothing changed. Anything else is from an earlier day.
 * One needs no call: "No data", which is always '=' and so never a reason to buy (AGT-012).
 */
const TODAYS = `((v.agent_call_id IS NULL AND v.signal = '=' AND v.label = 'No data') OR COALESCE(c.run_id = v.run_id AND c.symbol = v.symbol AND c.agent = v.check_name AND (c.outcome = 'ok' OR (c.outcome = 'reused' AND c.reject_reason IS NULL)), 0))`

export async function candidatesStep(env: Pick<Env, 'DB'>, run: Run, broker: Pick<Broker, 'positions' | 'openOrders' | 'asset'>): Promise<StepResult> {
  const db = env.DB;
  const unknown = (await stored(db, run)) ? [] : await decide(db, run, broker);
  // Kept from a buy by its news without the busiest hours alone: enough checks agree and none is '-' (ENG-040).
  const rows = await db.prepare(`SELECT COUNT(*) AS items, SUM(eligible) AS eligible, SUM(shortlisted) AS shortlisted,
      SUM(agree >= ?2 AND ineligible_reason = 'A check is negative' AND NOT EXISTS (SELECT 1 FROM verdicts v WHERE v.run_id = c.run_id AND v.symbol = c.symbol AND v.signal = '-')) AS warned,
      SUM(ineligible_reason LIKE 'No buy before %: on %') AS told, SUM(ineligible_reason LIKE 'No buy before %: a headline %') AS news, SUM(ineligible_reason = ?3) AS unread, SUM(ineligible_reason = ?4) AS silent, SUM(ineligible_reason = ?5) AS older FROM candidates c WHERE run_id = ?1`)
    .bind(run.runId, RULES.candidates.minPluses, EVENTS_NOT_READ, NEWS_NOT_READ, OLDER_NEWS_NOT_READ).first<{ items: number; eligible: number; shortlisted: number; warned: number; told: number; news: number; unread: number; silent: number; older: number }>();
  return { items: rows!.items, dropped: 0, costMicroUsd: 0, note: [`${rows!.eligible} eligible to buy, ${rows!.shortlisted} shown to the manager`, ...(rows!.warned ? [`${rows!.warned} not to be bought: negative news behind a burst of good news`] : []),
    ...(rows!.told ? [`${rows!.told} not to be bought: what the company told the SEC`] : []), ...(rows!.news ? [`${rows!.news} not to be bought: a grave headline`] : []), ...(rows!.unread ? [`${rows!.unread} not to be bought: its filings at the SEC were not read whole of late`] : []), ...(rows!.silent ? [`${rows!.silent} not to be bought: tonight's news was not read whole`] : []), ...(rows!.older ? [`${rows!.older} not to be bought: new on the list, and its older news was not read whole`] : []), ...unknown].join('; ') };
}

const stored = async (db: D1Database, run: Run): Promise<boolean> => (await db.prepare('SELECT 1 FROM candidates WHERE run_id = ? LIMIT 1').bind(run.runId).first()) !== null;

/** Another answer to the Sentiment check, for portfolio B of the Intelligence Engine (docs/36-intelligence.md section 6). The evening itself has none. */
export type OtherSentiment = ReadonlyMap<string, { signal: Signal; bullishPct: number | null }>;
/** What is known of every name this evening. */
export async function statesOf(db: D1Database, run: Run, held: ReadonlySet<string>, ordered: ReadonlySet<string>, other: OtherSentiment = new Map()): Promise<NameState[]> {
  const verdicts = new Map((await db.prepare(`SELECT v.symbol, v.check_name, v.signal, v.score, v.bullish_pct, v.above_200d_pct, ${TODAYS} AS todays FROM verdicts v LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.run_id = ?`).bind(run.runId).all<VerdictRow>())
    .results.map(v => [`${v.symbol} ${v.check_name}`, v]));

  const pinned = new Set(await pinsOfRun(db, run)), names: NameState[] = [];
  const { members } = await membersOf(db, run, [...held]);
  const all = members.map(m => m.symbol), [news, notRead] = await Promise.all([newsStops(db, all, RULES, run.asOf), newsNotRead(db, run, all)]);
  for (const assetClass of ['us_equity', 'crypto'] as const) {
    const closes = await closesOf(db, members.filter(m => m.assetClass === assetClass).map(m => m.symbol), assetClass, sessionOf(run, assetClass), run.asOf);
    // What each company told the SEC, for as long as the longest rule looks back and a day more (ADR-024). Coins have no company.
    const filings = assetClass === 'us_equity' ? await eventFilingsAsOf(db, [...closes.keys()], `${addDays(run.asOf.slice(0, 10), -Math.max(...Object.values(RULES.events.days)) - 1)}T00:00:00.000Z`, run.asOf) : null;
    for (const [symbol, found] of closes) {
      const readable = found instanceof Error ? null : found;
      const verdict = (check: VerdictRow['check_name']): VerdictRow | undefined => verdicts.get(`${symbol} ${check}`);
      const above = verdict('technicals')?.above_200d_pct ?? null, own = other.get(symbol);
      names.push({
        symbol,
        signals: { fundamentals: verdict('fundamentals')?.signal ?? 'none', sentiment: own?.signal ?? verdict('sentiment')?.signal ?? 'none', technicals: verdict('technicals')?.signal ?? 'none' },
        carried: verdict('fundamentals')?.todays === 0 || (!own && verdict('sentiment')?.todays === 0),
        fundamentalsScore: verdict('fundamentals')?.score ?? null, bullishPct: own ? own.bullishPct : verdict('sentiment')?.bullish_pct ?? null, warned: !own && hidesAWarning(verdict('sentiment')?.score ?? null, RULES.signals),
        aboveBps: above === null ? null : parseDecimal(above) / 10_000_000n,
        roseTooFast: readable && roseTooFast(readable.closes, RULES.chaseGuard.limitBps[assetClass], RULES.chaseGuard.sessions),
        eventStop: (filings && eventStop(filings.get(symbol) ?? null, RULES.events, run.asOf)) ?? news.get(symbol) ?? notRead.get(symbol) ?? null,
        // On a day the US market is closed no share is bought (ARC-004).
        priceFresh: readable !== null && !readable.stale && (assetClass === 'crypto' || run.usSession !== null),
        tradable: true, held: held.has(symbol), hasOpenOrder: ordered.has(symbol), // a stop too: beside nothing, or beside a crumb, it is an old one
         pinned: pinned.has(symbol),
      });
    }
  }
  return names;
}

/** Returns what the broker holds or has on order that Pentad does not know, for the step's note. */
async function decide(db: D1Database, run: Run, broker: Pick<Broker, 'positions' | 'openOrders' | 'asset'>): Promise<string[]> {
  const positions = await broker.positions();
  const held = await heldSymbols(db, run, positions, RULES.sizing.minOrderValueCents.crypto);
  const open = await broker.openOrders();
  const strange = (await membersOf(db, run, [...new Set([...positionSymbols(positions), ...orderedSymbols(open)])])).outside; // publish refuses the buys
  const names = await statesOf(db, run, held, new Set(open.map(o => o.symbol)));

  // Asking the broker about every name would be 150 calls. Only names that would go to the manager as a buy are asked
  // about; one it will not trade drops out, and the next in line takes its place and is asked about in turn.
  const asked = new Set<string>();
  let list = shortlist(names, RULES.candidates);
  for (let next = list.filter(c => c.eligible && !asked.has(c.symbol)); next.length; next = list.filter(c => c.eligible && !asked.has(c.symbol))) {
    for (const { symbol } of next) {
      asked.add(symbol);
      names.find(n => n.symbol === symbol)!.tradable = (await broker.asset(symbol))?.tradable === true;
    }
    list = shortlist(names, RULES.candidates);
  }

  // One statement, so the step is stored whole or not at all: positions and pins can change before a second try, and rows
  // from two different moments must never stand side by side. The first whole answer stands.
  const shown = new Set(list.map(c => c.symbol));
  const rows = names.map(n => ({ ...assess(n, RULES.candidates), shown: shown.has(n.symbol) }));
  await db.prepare(
    `INSERT INTO candidates (id, run_id, symbol, agree, eligible, ineligible_reason, score, shortlisted, created_at)
     SELECT ?1 || ':' || (value ->> 'symbol'), ?1, value ->> 'symbol', value ->> 'agree', value ->> 'eligible', value ->> 'ineligibleReason', value ->> 'score', value ->> 'shown', ?3
     FROM json_each(?2) WHERE NOT EXISTS (SELECT 1 FROM candidates WHERE run_id = ?1)`,
  ).bind(run.runId, JSON.stringify(rows), new Date().toISOString()).run();
  return strange.length ? [`held or on order under a name that was never in the universe, so no buys: ${strange.join(', ')}`] : [];
}
