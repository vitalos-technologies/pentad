// The manager of portfolio B (docs/36-intelligence.md section 6): the evening's own question with the engine's readings beside each name, the same answers and
// the same checks. It is given figures and lines that code wrote, never a sentence of the analyst (ADR-037 point 4). What comes of it is played on paper
// inside Pentad; no order can (INT-004).
import config from '../../../../../config/intelligence.json' with { type: 'json' };
import register from '../../../../../config/intel-sources.json' with { type: 'json' };
import { ask, type AgentSetup, type Clock } from '../../agents/ask.ts';
import { hashOf } from '../../agents/build.ts';
import { validateManager, type ManagerDecisions, type ManagerName, type ManagerSheet } from '../../agents/manager.ts';
import type { Model } from '../../agents/model.ts';
import { MANAGER, VERSION } from '../../agents/prompts/v3.ts';
import type { ManagerAnswer } from '../../agents/schemas.ts';
import { agentSetups, type Models } from '../../agents/setups.ts';
import { mayGoToTheModel } from '../../agents/sources.ts';
import type { Env } from '../../env.ts';
import type { Run } from '../../pipeline/run.ts';
import { london } from '../../run/schedule.ts';
import { instant } from '../../storage/asof.ts';
import { engineMeter } from './budget.ts';
import { back, readingsBy, sourcesOf } from './rows.ts';
import { mayBeShown, readingLine, type ReadingRow } from './sheet.ts';

export interface SheetB extends Omit<ManagerSheet, 'names'> { names: (ManagerName & { readings: string[] })[] }

export const MANAGER_B = `${MANAGER}
Each name also has "readings": what a second program worked out from news, company filings and insider trades. A reading with a sign goes from
-100, bad, to +100, good. The amount of evidence says how much there is to go on. A missing reading is no verdict, not a neutral one. Use the readings to
choose between decisions that the checks allow and to order your buys. They are no check: a reason still has to be true of the name's own checks.`;
const setupB = (models: Models): AgentSetup<ManagerAnswer> => ({ ...agentSetups(models).manager, system: MANAGER_B, promptVersion: `${VERSION}-b1` });

/** What the manager gets of a name's readings. How the price took it is left out: Technicals is the check for prices. */
const SHOWN = ['overall', 'news', 'momentum', 'insiders', 'events', 'sector', 'risk', 'opportunity', 'confidence'];
export function sheetB(sheet: ManagerSheet, readings: readonly ReadingRow[], before: readonly ReadingRow[]): SheetB {
  const of = (rows: readonly ReadingRow[], symbol: string, reading: string): ReadingRow | undefined => rows.find(r => r.subject === symbol && r.reading === reading);
  return { ...sheet, names: sheet.names.map(n => ({ ...n, readings: SHOWN.flatMap(k => { const r = of(readings, n.symbol, k); return r ? [readingLine(r, of(before, n.symbol, k))] : []; }) })) };
}

export interface ManagerBDeps { model: Model; models: Models; clock?: Clock }
/** Asks once for a run. Who keeps the answer asks no second time. */
export async function askManagerB(env: Pick<Env, 'DB' | 'RAW' | 'DATA_SOURCE'>, run: Pick<Run, 'runId' | 'londonDate' | 'asOf'>, own: ManagerSheet, deps: ManagerBDeps): Promise<{ answer: ManagerDecisions | null; note: string | null; costMicroUsd: number }> {
  if (!mayGoToTheModel(env.DATA_SOURCE).has('alpaca')) return { answer: null, note: "not asked: Alpaca's prices are not confirmed for the model", costMicroUsd: 0 };
  const at = instant(run.asOf), symbols = own.names.map(n => n.symbol), clock = deps.clock ?? { now: () => Date.now(), sleep: (ms: number) => new Promise<void>(done => { setTimeout(done, ms); }) };
  const shown = async (by: string): Promise<ReadingRow[]> => { const rows = await readingsBy(env.DB, symbols, by), from = await sourcesOf(env.DB, rows); return rows.filter(r => mayBeShown(JSON.parse(r.evidence), register, from)); };
  const sheet = sheetB(own, await shown(at), await shown(back(at, config.direction.days))), hash = await hashOf([sheet.portfolio, sheet.limits, sheet.names]);
  await env.RAW.put(`intel/sheets/${run.londonDate}/manager-b-${hash}.json`, JSON.stringify(sheet), { httpMetadata: { contentType: 'application/json' } });
  // An evening that is played late is paid for on the day it is played.
  const got = await ask(setupB(deps.models), `intel:${run.runId}:manager-b`, sheet, hash, raw => validateManager(raw, sheet), { model: deps.model, meter: engineMeter(env.DB, london(clock.now()).date), clock });
  const refused = got.answer?.refused ?? [];
  return { answer: got.answer, costMicroUsd: got.calls.reduce((n, c) => n + (c.cost_micro_usd ?? 0), 0), note: 'why' in got ? { budget: 'the engine has used up its money for today', rejected: 'the answer was refused', error: 'the call failed' }[got.why] : refused.length ? `dropped, its reason does not hold: ${refused.map(r => `${r.symbol} ${r.action}`).join(', ')}` : null };
}
