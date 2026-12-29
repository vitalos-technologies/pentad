// The Phase 3 dry run (AGT-050): every question of one evening for a universe of the full size, through the real sheets,
// prompts, meter, retries and validators, and then the manager once. The companies, their figures and their news are
// invented, because on real data only SEC's facts may go to the model today. So cost and time are measured and the verdicts
// are not: nobody can say whether an opinion about an invented company is right.
//   node test/agents/dry-run.ts live        run by agents-live.yml, for the gate; without a key it fails and says "waiting"
//   node test/agents/dry-run.ts rehearsal   the same on the fake model: it proves the command, never the gate
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fundamentalsSignal, sentimentSignal } from '@pentad/core/signals';
import { tradingRules } from '@pentad/core/rules';
import { ask, type Asked } from '../../src/agents/ask.ts';
import { fundamentalsSheet, hashOf, sentimentSheet, sheetHash, type NameRows } from '../../src/agents/build.ts';
import type { FactConfig } from '../../src/agents/facts.ts';
import { fakeModel } from '../../src/agents/fake-model.ts';
import { memoryLedger } from '../../src/agents/ledger.ts';
import { LIMITS, counted, kindOf, productionModels } from './live.ts';
import { managerSheet, validateManager, type VerdictRow } from '../../src/agents/manager.ts';
import { Meter, type Prices } from '../../src/agents/meter.ts';
import { anthropicModel, type Model } from '../../src/agents/model.ts';
import { agentSetups, PROMPT_VERSION, type Models } from '../../src/agents/setups.ts';
import { WHILE_BUILDING } from '../../src/agents/sources.ts';
import { parseBannedWords, validateFundamentals, validateSentiment, type TextRules } from '../../src/agents/validate.ts';

const root = path.join(import.meta.dirname, '../../../..');
const read = (p: string): string => fs.readFileSync(path.join(root, p), 'utf8');
const config = JSON.parse(read('config/trading.json')) as { universe: Record<'UNIVERSE_US' | 'UNIVERSE_GLOBAL' | 'UNIVERSE_CRYPTO', number>; budgets: { AI_DAILY_BUDGET_USD: number }; run: { RESEARCH_CONCURRENCY: number; MANAGER_SHORTLIST: number } };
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
    coin: coin ? [{ market_cap_usd: base, circulating_supply: String(base / 100), change_7d_pct: String((k % 17) - 8), change_30d_pct: String((k % 41) - 20), fetched_at: FETCHED }] : [],
    news: Array.from({ length: 12 + (k % 9) }, (_, i) => ({ provider: 'alpaca', provider_id: `${k}-${i}`, kind: 'news', headline: `${name} ${HEADS[(k * 5 + i) % HEADS.length]!} ${PLACES[(k + i) % PLACES.length]!}`, summary: BODIES[(k + i) % BODIES.length]!, source: ['Benzinga', 'Wire One', 'Market Desk', 'Daily Ledger'][i % 4]!, published_at: `2026-12-${28 - (i % 3)}T${String(20 - i).padStart(2, '0')}:00:00.000Z`, fetched_at: FETCHED })),
  };
}

// ---- the evening ----
/** Where the run stops itself: under the evening's own budget, so that a red-team run on the same day fits beside it. */
export const LIMIT_USD = Math.min(0.9, config.budgets.AI_DAILY_BUDGET_USD);
interface Line { calls: number; tokensIn: number; tokensOut: number; costUsd: number }
export interface Report { names: number; questions: number; verdicts: number; refused: number; failed: number; overBudget: number; manager: 'answered' | 'refused' | 'error' | 'budget'; agents: Record<string, Line>; costUsd: number; minutes: number; /** Why calls gave nothing, one entry a call: our own words only. */ reasons: string[] }

export async function dryRun(model: Model, models: Models, rules: Omit<TextRules, 'tickers'>, { size = config.universe, clock = { now: () => Date.now(), sleep: (ms: number) => new Promise<void>(done => { setTimeout(done, ms); }) } } = {}): Promise<Report> {
  const shares = size.UNIVERSE_US + size.UNIVERSE_GLOBAL, universe = Array.from({ length: shares + size.UNIVERSE_CRYPTO }, (_, k) => invented(k, k >= shares));
  const text: TextRules = { ...rules, tickers: new Set(universe.map(n => n.symbol)) };
  const ledger = memoryLedger(), meter = new Meter(LIMIT_USD, ledger, prices), setups = agentSetups(models), deps = { model, meter, clock };
  const report: Report = { names: universe.length, questions: 0, verdicts: 0, refused: 0, failed: 0, overBudget: 0, manager: 'error', agents: {}, costUsd: 0, minutes: 0, reasons: [] };
  const began = clock.now(), checks: (VerdictRow & { signal: string })[] = [];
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
  const todo = universe.flatMap(n => [[n, 'fundamentals'], [n, 'sentiment']] as const);
  await Promise.all(Array.from({ length: config.run.RESEARCH_CONCURRENCY }, async () => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const [rows, check] = next, sheet = check === 'fundamentals' ? fundamentalsSheet(rows, AS_OF, LAST_RUN, concepts, WHILE_BUILDING) : sentimentSheet(rows, AS_OF, WHILE_BUILDING);
      const id = `dry:${rows.symbol}:${check}`, hash = await sheetHash(sheet), add = (label: string, signal: string, words: string): void => { checks.push({ symbol: rows.symbol, check_name: check, label, signal, text: words, carried_from: null }); };
      if (check === 'fundamentals') {
        const asked = await ask(setups.fundamentals, id, sheet, hash, raw => validateFundamentals(raw, sheet, text), deps), a = count(asked);
        tally(asked);
        if (a) { const s = fundamentalsSignal(a.score, SIGNALS); add(s.label, s.signal, a.summary); }
      } else {
        const asked = await ask(setups.sentiment, id, sheet, hash, raw => validateSentiment(raw, sheet, text), deps), a = count(asked);
        tally(asked);
        if (a) { const s = sentimentSignal(a.labels.map(l => l.label), SIGNALS); add(s.label, s.signal, `${a.bull_case} ${a.bear_case}`); }
      }
    }
  }));
  // The manager, on as many names as a usual evening shows: five that are held and the best of the rest.
  const agree = (symbol: string): number => checks.filter(c => c.symbol === symbol && c.signal === '+').length + 1;
  const ranked = universe.map(n => n.symbol).filter(s => checks.filter(c => c.symbol === s).length === 2).sort((a, b) => agree(b) - agree(a) || (a < b ? -1 : 1)), shown = ranked.slice(0, config.run.MANAGER_SHORTLIST + 5), held = shown.slice(-5);
  const technicals = shown.map((symbol): VerdictRow => ({ symbol, check_name: 'technicals', label: 'Pass', text: '12% above the 200-day average, which has risen for 9 weeks.', carried_from: null }));
  const sheet = managerSheet(AS_OF, shown.map(symbol => ({ symbol, agree: agree(symbol), eligible: held.includes(symbol) ? 0 : 1, ineligible_reason: held.includes(symbol) ? 'Already held' : null, score: agree(symbol) * 100_000 })), [...checks.filter(c => shown.includes(c.symbol)), ...technicals], { valueCents: 10_000_000n, cashCents: 7_500_000n, positions: held.map(symbol => ({ symbol, valueCents: 500_000n })) });
  if (shown.length) {
    const asked = await ask(setups.manager, 'dry:manager', sheet, await hashOf([sheet]), raw => validateManager(raw, sheet, text), deps);
    count(asked);
    report.manager = asked.answer ? 'answered' : 'why' in asked ? asked.why === 'rejected' ? 'refused' : asked.why : 'error';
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
  console.log(`Dry run on an invented universe with invented news${mode === 'live' ? ` (${models.research}, ${models.manager})` : ', and on the FAKE model: a rehearsal, not the gate'}. Its cost and time are measured; its verdicts are not.`);
  const r = await dryRun(mode === 'live' ? anthropicModel(key!) : fakeModel(), models, parseBannedWords(read('scripts/banned_words.yaml')));
  for (const [agent, l] of Object.entries(r.agents)) console.log(`${agent}: ${l.calls} calls, ${l.tokensIn} tokens in, ${l.tokensOut} out, $${l.costUsd.toFixed(4)}`);
  console.log(`${r.names} names, ${r.questions} questions: ${r.verdicts} verdicts, ${r.refused} refused by the validators, ${r.failed} calls failed, ${r.overBudget} not reached by the budget; the manager: ${r.manager}`);
  if (r.reasons.length) console.log(`calls that gave nothing to use: ${counted(r.reasons)}`);
  console.log(`$${r.costUsd.toFixed(4)} in ${r.minutes.toFixed(1)} minutes, prompt ${PROMPT_VERSION}. Fetching the data is not in the time.`);
  const wrong = shortOf(r, { coveragePct: Number(process.env.GATE_DRYRUN_COVERAGE_MIN_PCT || LIMITS.dryrun_coverage_min_pct), costUsd: Number(process.env.GATE_DRYRUN_COST_MAX_USD || LIMITS.dryrun_cost_max_usd), minutes: Number(process.env.GATE_RUN_MAX_MINUTES || LIMITS.run_max_minutes) });
  if (wrong.length) stop(wrong.join('\n'));
}
