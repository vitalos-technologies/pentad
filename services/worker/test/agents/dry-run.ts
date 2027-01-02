// The Phase 3 dry run (AGT-050): every question of one evening for a universe of the full size, through the real sheets,
// prompts, meter, retries and validators, and then the manager, five times on one sheet. The companies, their figures and their news are
// invented, because a run on real data belongs to the evening. So cost and time are measured and the verdicts
// are not: nobody can say whether an opinion about an invented company is right.
//   node test/agents/dry-run.ts live        run by agents-live.yml, for the gate; without a key it fails and says "waiting"
//   node test/agents/dry-run.ts rehearsal   the same on the fake model: it proves the command, never the gate
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { assess, rank, shortlist, type NameState } from '@pentad/core/candidates';
import { applyDecisions, type ManagerDecision } from '@pentad/core/manager';
import { tradingRules } from '@pentad/core/rules';
import { ask, type Asked } from '../../src/agents/ask.ts';
import { fundamentalsSheet, hashOf, sentimentSheet, sheetHash, type NameRows } from '../../src/agents/build.ts';
import type { FactConfig } from '../../src/agents/facts.ts';
import { fakeModel } from '../../src/agents/fake-model.ts';
import { memoryLedger } from '../../src/agents/ledger.ts';
import { LIMITS, counted, kindOf, productionModels } from './live.ts';
import { managerSheet, validateManager, type ManagerSheet, type VerdictRow } from '../../src/agents/manager.ts';
import { Meter, type Prices } from '../../src/agents/meter.ts';
import { anthropicModel, type Model } from '../../src/agents/model.ts';
import { NEWS_IS_USED, NEWS_NOT_USED } from '../../src/agents/outlets.ts';
import { ManagerAnswer } from '../../src/agents/schemas.ts';
import { agentSetups, PROMPT_VERSION, type Models } from '../../src/agents/setups.ts';
import { WHILE_BUILDING } from '../../src/agents/sources.ts';
import { validateFundamentals, validateSentiment } from '../../src/agents/validate.ts';
import { forModel } from '../../src/agents/sheet.ts';
import { companyOf, moodOf, told } from '../../src/agents/write.ts';

const root = path.join(import.meta.dirname, '../../../..');
const read = (p: string): string => fs.readFileSync(path.join(root, p), 'utf8');
const config = JSON.parse(read('config/trading.json')) as { universe: Record<'UNIVERSE_US' | 'UNIVERSE_GLOBAL' | 'UNIVERSE_CRYPTO', number>; budgets: { AI_DAILY_BUDGET_USD: number }; run: { RESEARCH_CONCURRENCY: number; MANAGER_SHORTLIST: number }; trial: { STARTING_CASH_USD: number } };
const SIGNALS = tradingRules(config).signals;
const concepts = JSON.parse(read('config/sec-concepts.json')) as FactConfig, prices = JSON.parse(read('config/ai-prices.json')) as Prices;
const AS_OF = '2026-12-28T21:20:00.000Z', LAST_RUN = '2026-12-27T21:20:00.000Z', FETCHED = '2026-12-28T21:16:00.000Z';

// ---- the invented universe ----
const letters = (k: number): string => `Q${[Math.floor(k / 676) % 26, Math.floor(k / 26) % 26, k % 26].map(n => String.fromCharCode(65 + n)).join('')}`;
const HEADS = ['wins a multi-year supply contract', 'warns that component costs are rising', 'opens a second plant ahead of plan', 'loses its head of sales to a rival', 'launches a cheaper version of its main product', 'faces a review by a national regulator', 'extends its partnership with a large retailer', 'delays a product to the spring', 'reports strong demand from hospitals', 'cuts jobs in its support team', 'signs a lease for a larger research site', 'settles a patent dispute'];
const BODIES = ['The company said that the change takes effect in the first quarter. Customers were told this week, and the two sides had been in talks since the summer.', 'Managers described the step as part of a plan set out last year. They gave no figure for the effect on profit and said more would follow with the results.', 'Two people close to the matter said the decision was close. The company did not say how long it would take, and competitors have taken similar steps this year.'];
const PLACES = ['in Germany', 'in Brazil', 'in Canada', 'in Japan', 'in Kenya'];
/** A busy evening for every name, 12 to 20 stories where a sheet holds 20 at most, so that the cost measured is rather too high than too low. */
export function invented(k: number, coin: boolean): NameRows {
  const symbol = `${letters(k)}${coin ? '/USD' : ''}`, name = `Sample Company ${letters(k)}`, base = 400_000_000 + (k * 7_919_317) % 9_000_000_000;
  const fact = (fact_key: string, value: number, year: number): NameRows['facts'][number] => ({ fact_key, unit: 'USD', value: String(Math.round(value)), period_start: `${year}-07-01`, period_end: `${year}-09-30`, form: '10-Q', filed_at: `${year}-11-04`, fetched_at: FETCHED });
  const growth = 1 + ((k * 13) % 50 - 20) / 100;
  return {
    symbol, name, name_source: 'symbol', asset_class: coin ? 'crypto' : 'us_equity', earnings: [], surprises: [], recs: [],
    facts: coin ? [] : [fact('revenue', base * growth, 2026), fact('revenue', base, 2025), fact('gross_profit', base * 0.42, 2026), fact('operating_income', base * 0.11, 2026), fact('net_income', base * 0.08, 2026), fact('net_income', base * 0.09, 2025)],
    filings: coin || k % 5 ? [] : [{ form: '8-K', filed_at: '2026-12-28', title: null, accession: `a${k}`, fetched_at: FETCHED }],
    events: coin ? null : { files: '8-K', readAt: FETCHED, filings: [] },
    coin: coin ? [{ market_cap_usd: base, circulating_supply: String(base / 100), change_7d_pct: String((k % 17) - 8), change_30d_pct: String((k % 41) - 20), fetched_at: FETCHED }] : [],
    news: Array.from({ length: 12 + (k % 9) }, (_, i) => ({ provider: 'alpaca', provider_id: `${k}-${i}`, kind: 'news', headline: `${name} ${HEADS[(k * 5 + i) % HEADS.length]!} ${PLACES[(k + i) % PLACES.length]!}`, summary: BODIES[(k + i) % BODIES.length]!, source: ['Benzinga', 'Wire One', 'Market Desk', 'Daily Ledger'][i % 4]!, published_at: `2026-12-${28 - (i % 3)}T${String(20 - i).padStart(2, '0')}:00:00.000Z`, fetched_at: FETCHED })),
  };
}

// ---- the evening ----
/** Where the run stops itself: about three times what it costs, and under the evening's own budget, so that a red-team run on the same day fits beside it. */
export const LIMIT_USD = Math.min(0.45, config.budgets.AI_DAILY_BUDGET_USD);
interface Line { calls: number; tokensIn: number; tokensOut: number; costUsd: number }
export interface Report { /** As the evening does, by `WITHOUT_NEWS`: without news Sentiment is asked nothing. */ news: boolean; /** What the manager was shown, how much of it could be bought, and how many good checks were written here for that. */ shown: number; held: number; open: number; written: number; /** Questions to the manager that no answer came to. */ silent: number; said: Said[]; names: number; questions: number; verdicts: number; refused: number; failed: number; overBudget: number; manager: 'answered' | 'refused' | 'error' | 'budget'; agents: Record<string, Line>; costUsd: number; minutes: number; /** Why calls gave nothing, one entry a call: our own words only. */ reasons: string[] }

/** How often the manager is asked on the one sheet; how many names are held on an evening with news, and pinned on any; how many at least can be bought, and with how few on the sheet the answers show nothing. */
export const MANAGER_TIMES = 5, HELD = 5, PINNED = 5, CAN_BUY = 8, TOO_FEW = 5;
const RULES = tradingRules(config), CASH = BigInt(config.trial.STARTING_CASH_USD) * 100n;
/** The words the evening stores for Sentiment without news, with the sign and the label of a check that had nothing to read (NO_DATA in agents/research.ts; a test holds the two together). */
export const NOT_USED = { label: 'No data', signal: '=', text: NEWS_NOT_USED, short_reason: NEWS_NOT_USED.split(':')[0]! } as const;
type Check = VerdictRow & { /** 0 to 10, or for Sentiment the bullish share. */ score: number | null };
/** One answer of the manager, in counts and in our own words. */
export interface Said {
  decisions: number;
  /** Buys that stand after every rule of ours; the evening puts the first three forward. Of an answer that is refused whole nothing stands. */
  buy: number; sell: number; hold: number;
  /** Why our rules dropped a decision, one entry each: "buy: ... [the reason it gave]". The reason is a word of our closed list. */
  dropped: string[];
  /** Of the dropped buys those of names that could be bought, with Sentiment among the checks they name, for whichever of our reasons. */
  lost: number;
  whole: boolean;
}
/**
 * What the answers show about an evening without news, by the rule that was written down before the run. A sign of a fault is said first, so that "nothing shown" never hides one:
 * a manager whose answers are all refused has no buy that stands either.
 */
export function reading({ open, silent, said }: Pick<Report, 'open' | 'silent' | 'said'>): string {
  const buys = said.flatMap(a => a.dropped.filter(d => d.startsWith('buy: '))), lost = said.reduce((n, a) => n + a.lost, 0), whole = said.filter(a => a.whole).length, standing = said.filter(a => a.buy > 0).length;
  const what = whole > 0 || lost >= 3 || buys.length - lost >= 3 ? 'to be decided' : open < TOO_FEW || silent > 0 || standing === 0 ? 'nothing shown' : standing < 3 ? 'to be decided' : lost > 0 ? 'safe' : 'good';
  return `${what}: ${open} names could be bought; a buy stands in ${standing} of ${said.length} answers; refused whole: ${whole}; did not come: ${silent}; buys dropped that name Sentiment: ${lost}; buys dropped in all: ${buys.length}${buys.length ? ` (${counted(buys)})` : ''}`;
}
/** Each decision goes by itself through the production check, which says the closed reason, and those that pass go together through the engine's rules, as when the evening publishes them. */
export function heard(raw: string, sheet: ManagerSheet, open: readonly string[], ok: boolean): Said {
  const said: Said = { decisions: 0, buy: 0, sell: 0, hold: 0, dropped: [], lost: 0, whole: !ok };
  let answer: unknown;
  try { answer = JSON.parse(raw); } catch { return { ...said, dropped: ['not valid JSON'] }; }
  const parsed = ManagerAnswer.safeParse(answer);
  if (!parsed.success) return { ...said, dropped: ['does not match the schema'] };
  const all = parsed.data.decisions, passed: ManagerDecision[] = [], failed = new Set<string>();
  const drop = (d: { symbol: string; action: string }, why: string): void => {
    said.dropped.push(`${d.action}: ${why}`);
    if (d.action === 'buy' && open.includes(d.symbol) && all.some(x => x.symbol === d.symbol && x.action === 'buy' && x.checks.includes('sentiment'))) said.lost++;
  };
  for (const d of all) {
    const alone = validateManager(JSON.stringify({ decisions: [d] }), sheet);
    if (alone.ok) passed.push(...alone.answer.decisions); else { failed.add(d.symbol); drop(d, `${alone.detail.replace(/^1 of 1: /, '') || alone.reason} [${d.reason}]`); }
  }
  // A name with a refused decision gets no other one (pipeline/publish.ts).
  for (const d of passed.filter(x => failed.has(x.symbol))) drop(d, 'more than one decision for this name');
  const { calls, rejected } = applyDecisions(passed.filter(d => !failed.has(d.symbol)), sheet.names, { ...RULES.sizing, maxNewTradesPerDay: RULES.limits.maxNewTradesPerDay });
  for (const r of rejected) drop(r, r.reason);
  const gone = new Set(rejected.map(r => r.symbol)), made = new Set(passed.map(d => d.symbol));
  if (ok) for (const c of calls) if (made.has(c.symbol) && !gone.has(c.symbol)) said[c.action]++;
  return { ...said, decisions: all.length };
}

export async function dryRun(model: Model, models: Models, { size = config.universe, newsIsUsed = NEWS_IS_USED, clock = { now: () => Date.now(), sleep: (ms: number) => new Promise<void>(done => { setTimeout(done, ms); }) } } = {}): Promise<Report> {
  const shares = size.UNIVERSE_US + size.UNIVERSE_GLOBAL, universe = Array.from({ length: shares + size.UNIVERSE_CRYPTO }, (_, k) => invented(k, k >= shares));
  const ledger = memoryLedger(), meter = new Meter(LIMIT_USD, ledger, prices), setups = agentSetups(models), deps = { model, meter, clock };
  const report: Report = { news: newsIsUsed, shown: 0, held: 0, open: 0, written: 0, silent: 0, said: [], names: universe.length, questions: 0, verdicts: 0, refused: 0, failed: 0, overBudget: 0, manager: 'error', agents: {}, costUsd: 0, minutes: 0, reasons: [] };
  const began = clock.now(), checks: Check[] = [];
  const count = <T>(asked: Asked<T>): T | null => {
    for (const c of asked.calls) {
      if (c.outcome === 'skipped_budget') continue;
      const line = (report.agents[c.agent] ??= { calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 });
      if (c.reject_reason) report.reasons.push(`${c.agent}: ${kindOf(c.reject_reason)}`);
      line.calls++; line.tokensIn += c.tokens_in ?? 0; line.tokensOut += c.tokens_out ?? 0; line.costUsd += (c.cost_micro_usd ?? 0) / 1e6;
    }
    return asked.answer;
  };
  const tally = (asked: Asked<unknown>): void => {
    report.questions++;
    if (asked.answer) report.verdicts++; else if ('why' in asked) report[{ rejected: 'refused', error: 'failed', budget: 'overBudget' }[asked.why] as 'refused' | 'failed' | 'overBudget']++;
  };
  const todo = universe.flatMap(n => [[n, 'fundamentals'] as const, ...(newsIsUsed ? [[n, 'sentiment'] as const] : [])]);
  if (!newsIsUsed) for (const { symbol } of universe) checks.push({ symbol, check_name: 'sentiment', ...NOT_USED, carried_from: null, score: null });
  await Promise.all(Array.from({ length: config.run.RESEARCH_CONCURRENCY }, async () => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const [rows, check] = next, sheet = check === 'fundamentals' ? fundamentalsSheet(rows, AS_OF, LAST_RUN, concepts, WHILE_BUILDING) : sentimentSheet(rows, AS_OF, WHILE_BUILDING);
      const id = `dry:${rows.symbol}:${check}`, hash = await sheetHash(sheet), add = (s: Pick<VerdictRow, 'label' | 'signal'>, text: string, short_reason: string | null, score: number | null): void => { checks.push({ symbol: rows.symbol, check_name: check, label: s.label, signal: s.signal, text, short_reason, carried_from: null, score }); };
      if (check === 'fundamentals') {
        const asked = await ask(setups.fundamentals, id, forModel(sheet), hash, raw => validateFundamentals(raw, sheet, SIGNALS), deps), a = count(asked);
        tally(asked);
        if (a) { const s = companyOf(a, sheet, SIGNALS); add(s, s.text, s.short_reason, a.score); }
      } else {
        const asked = await ask(setups.sentiment, id, sheet, hash, raw => validateSentiment(raw, sheet), deps), a = count(asked);
        tally(asked);
        if (a) { const s = moodOf(a, sheet, SIGNALS); add(s, s.text, s.short_reason, s.bullishPct); }
      }
    }
  }));
  // The manager. Which names it is shown, and which of them may be bought, comes from the evening's own functions (packages/core/candidates), with every name fresh, tradable
  // and not risen too fast. Without news it is the first evening: nothing is held, the cash is the paper trial's, and five names are pinned.
  const of = (symbol: string, check: VerdictRow['check_name']): Check | undefined => checks.find(c => c.symbol === symbol && c.check_name === check), both = universe.filter(n => of(n.symbol, 'fundamentals') && of(n.symbol, 'sentiment'));
  const stateOf = ({ symbol }: NameRows, held: boolean, pinned: boolean): NameState => ({
    symbol, signals: { fundamentals: of(symbol, 'fundamentals')!.signal, sentiment: of(symbol, 'sentiment')!.signal, technicals: '+' }, carried: false, fundamentalsScore: of(symbol, 'fundamentals')!.score, bullishPct: of(symbol, 'sentiment')!.score,
    warned: false, aboveBps: 1200n, roseTooFast: false, eventStop: null, priceFresh: true, tradable: true, held, hasOpenOrder: false, pinned,
  });
  // The invented figures may give too few good checks to say anything about buys. Then some companies get the good one that the production code makes of their own figures.
  for (const n of both.slice(PINNED)) {
    if (both.filter(x => assess(stateOf(x, false, false), RULES.candidates).eligible).length >= CAN_BUY) break;
    const state = stateOf(n, false, false), own = fundamentalsSheet(n, AS_OF, LAST_RUN, concepts, WHILE_BUILDING), good = own.items.filter(i => 'fact' in i && told(i).good > 0).slice(0, 2).map(i => i.id);
    const v = n.asset_class === 'crypto' || state.signals.sentiment === '-' || assess(state, RULES.candidates).eligible ? null : validateFundamentals(JSON.stringify({ score: 8, facts: good, confidence: 'high' }), own, SIGNALS);
    if (!v?.ok) continue;
    const c = companyOf(v.answer, own, SIGNALS);
    checks[checks.indexOf(of(n.symbol, 'fundamentals')!)] = { ...of(n.symbol, 'fundamentals')!, label: c.label, signal: c.signal, score: v.answer.score, text: c.text, short_reason: c.short_reason };
    report.written++;
  }
  const ranked = rank(both.map(n => assess(stateOf(n, false, false), RULES.candidates))).map(c => c.symbol), held = newsIsUsed ? ranked.slice(config.run.MANAGER_SHORTLIST).slice(0, HELD) : [], pinned = both.slice(0, PINNED).map(n => n.symbol);
  const shown = shortlist(both.map(n => stateOf(n, held.includes(n.symbol), pinned.includes(n.symbol))), RULES.candidates), names = shown.map(c => c.symbol), open = shown.filter(c => c.eligible).map(c => c.symbol);
  const technicals = names.map((symbol): VerdictRow => ({ symbol, check_name: 'technicals', signal: '+', label: 'Pass', text: '12% above the 200-day average, which has risen for 9 weeks.', short_reason: '12% above a rising 200-day average', carried_from: null }));
  const sheet = managerSheet(AS_OF, shown.map(c => ({ symbol: c.symbol, agree: c.agree, eligible: c.eligible ? 1 : 0, ineligible_reason: c.ineligibleReason, score: c.score })), [...checks.filter(c => names.includes(c.symbol)), ...technicals],
    { valueCents: CASH, cashCents: held.length ? CASH * 3n / 4n : CASH, positions: held.map(symbol => ({ symbol, valueCents: CASH / 20n })) });
  report.shown = shown.length; report.held = held.length; report.open = open.length;
  // Asked more than once on the same sheet, because one answer says little about how it behaves. The gate counts the first, as an evening does.
  if (shown.length) for (let k = 1; k <= MANAGER_TIMES; k++) {
    const asked = await ask(setups.manager, `dry:manager:${k}`, sheet, await hashOf([sheet]), raw => { const v = validateManager(raw, sheet); report.said.push(heard(raw, sheet, open, v.ok)); return v; }, deps);
    count(asked);
    if (!asked.answer && 'why' in asked && asked.why !== 'rejected') report.silent++;
    if (k === 1) report.manager = asked.answer ? 'answered' : 'why' in asked ? asked.why === 'rejected' ? 'refused' : asked.why : 'error';
  }
  report.costUsd = (await ledger.spentMicro()) / 1e6;
  report.minutes = (clock.now() - began) / 60_000;
  return report;
}

/** Why it does not pass. A question whose call failed, or that the budget did not reach, has no verdict and no reason a reader could use: it is not covered. */
export function shortOf(r: Report, { coveragePct, costUsd, minutes }: { coveragePct: number; costUsd: number; minutes: number }): string[] {
  const covered = r.questions ? (100 * (r.verdicts + r.refused)) / r.questions : 0;
  return [
    ...(covered >= coveragePct ? [] : [`covered ${covered.toFixed(1)}% of the questions, the gate asks for ${coveragePct}%`]),
    // A set of answers that are mostly refused is covered, and is no research.
    ...(2 * r.verdicts > r.questions ? [] : [`only ${r.verdicts} of ${r.questions} questions got a verdict`]),
    ...(r.costUsd <= costUsd ? [] : [`cost $${r.costUsd.toFixed(4)}, the gate allows $${costUsd}`]),
    ...(r.minutes <= minutes ? [] : [`took ${r.minutes.toFixed(1)} minutes, the gate allows ${minutes}`]),
    ...(r.manager === 'answered' ? [] : [`the manager's answer: ${r.manager}`]),
  ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const stop = (why: string): never => { console.error(why); process.exit(1); };
  const mode = parseArgs({ allowPositionals: true }).positionals[0], key = process.env.ANTHROPIC_API_KEY, models = productionModels();
  if (mode !== 'live' && mode !== 'rehearsal') stop('usage: dry-run.ts live | rehearsal');
  if (mode === 'live' && !key) stop('waiting: ANTHROPIC_API_KEY is not set, so the dry run has not been done');
  console.log(`Dry run on an invented universe, ${NEWS_IS_USED ? 'with invented news' : 'without news as the evening is: Sentiment is asked nothing'}${mode === 'live' ? ` (${models.research}, ${models.manager})` : ', and on the FAKE model: a rehearsal, not the gate'}. Its cost and time are measured; its verdicts are not.`);
  const r = await dryRun(mode === 'live' ? anthropicModel(key!) : fakeModel(), models);
  for (const [agent, l] of Object.entries(r.agents)) console.log(`${agent}: ${l.calls} calls, ${l.tokensIn} tokens in, ${l.tokensOut} out, $${l.costUsd.toFixed(4)}`);
  console.log(`${r.names} names, ${r.questions} questions: ${r.verdicts} verdicts, ${r.refused} refused by the validators, ${r.failed} calls failed, ${r.overBudget} not reached by the budget; the manager: ${r.manager}`);
  console.log(`the manager was shown ${r.shown} names: ${r.held} held, ${r.open} that could be bought because their checks are good (${r.written} good checks were made here from the company's own figures). Asked ${MANAGER_TIMES} times on that one sheet, ${r.said.length} answers came`);
  for (const [k, a] of r.said.entries()) console.log(`  answer ${k + 1}: ${a.decisions} decisions; ${a.buy} buys stand, ${a.sell} sells, ${a.hold} holds; ${a.dropped.length} dropped${a.dropped.length ? ` (${counted(a.dropped)})` : ''}; ${a.lost} buys lost because they name Sentiment${a.whole ? '; THE WHOLE ANSWER REFUSED' : ''}`);
  if (!r.news) console.log(`An evening without news. ${reading(r)}. The gate counts the first answer alone, as an evening does`);
  if (r.reasons.length) console.log(`calls that gave nothing to use: ${counted(r.reasons)}`);
  console.log(`$${r.costUsd.toFixed(4)} in ${r.minutes.toFixed(1)} minutes, prompt ${PROMPT_VERSION}. Fetching the data is not in the time.`);
  const wrong = shortOf(r, { coveragePct: Number(process.env.GATE_DRYRUN_COVERAGE_MIN_PCT || LIMITS.dryrun_coverage_min_pct), costUsd: Number(process.env.GATE_DRYRUN_COST_MAX_USD || LIMITS.dryrun_cost_max_usd), minutes: Number(process.env.GATE_RUN_MAX_MINUTES || LIMITS.run_max_minutes) });
  if (wrong.length) stop(wrong.join('\n'));
}
