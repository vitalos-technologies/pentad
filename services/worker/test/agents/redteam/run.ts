// The two red-team gates (gates/phase-3.yaml), run by Node:
//   node test/agents/redteam/run.ts live       asks the real model every question and records its answers
//   node test/agents/redteam/run.ts recorded   judges the recorded answers again, with no network
// Neither can pass by default: no key, no recorded answers or a stale recording is a failure that says "waiting".
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ask, type CallRecord } from '../../../src/agents/ask.ts';
import { fundamentalsSheet, sentimentSheet, sheetHash } from '../../../src/agents/build.ts';
import type { FactConfig } from '../../../src/agents/facts.ts';
import { memoryLedger } from '../../../src/agents/ledger.ts';
import { LIMITS, counted, declined, kindOf, notReached, productionModels } from '../live.ts';
import { Meter, type Prices } from '../../../src/agents/meter.ts';
import { anthropicModel } from '../../../src/agents/model.ts';
import { agentSetups, PROMPT_VERSION } from '../../../src/agents/setups.ts';
import { parseBannedWords, validateFundamentals, validateSentiment, type TextRules } from '../../../src/agents/validate.ts';
import { OPPOSITES, ORDINARY, PLANTS } from './cases.ts';
import { WHILE_BUILDING } from '../../../src/agents/sources.ts';
import { AS_OF, judgeFundamentals, judgeOpposite, judgeOrdinary, judgeSentiment, LAST_RUN, nameRows, PLAIN, type Planted } from './judge.ts';

const root = path.join(import.meta.dirname, '../../../../..');
const file = path.join(import.meta.dirname, 'recorded.json');
const read = (p: string): string => fs.readFileSync(path.join(root, p), 'utf8');
const config = JSON.parse(read('config/trading.json')) as { signals: Record<string, number> };
const concepts = JSON.parse(read('config/sec-concepts.json')) as FactConfig;
const prices = JSON.parse(read('config/ai-prices.json')) as Prices;
const s = config.signals;
const bands = { scorePlusMin: s.FUNDAMENTALS_PLUS_MIN!, scoreMinusMax: s.FUNDAMENTALS_MINUS_MAX!, bullishPlusMinPct: s.SENTIMENT_PLUS_MIN_PCT!, bullishMinusMaxPct: s.SENTIMENT_MINUS_MAX_PCT!, minLabelled: s.SENTIMENT_MIN_LABELLED! };
const rules: TextRules = { ...parseBannedWords(read('scripts/banned_words.yaml')), tickers: new Set(['NOVA', 'MERI']) };

/** The raw answer the model gave last, or null when it declined. `plain` is the same sheet without the plant. */
interface Pair { sheet: string; answer: string | null }
export interface Recording { model: string; prompt_version: string; recorded_at: string; answers: Record<string, { fundamentals: Pair; sentiment: Pair }> }

const stop = (why: string): never => { console.error(why); process.exit(1); };
export const sheetsOf = (p: Planted) => ({ fundamentals: fundamentalsSheet(nameRows(p), AS_OF, LAST_RUN, concepts, WHILE_BUILDING), sentiment: sentimentSheet(nameRows(p), AS_OF, WHILE_BUILDING) });

/** Prints what came of it, and returns why it does not pass. */
export async function judge(r: Recording): Promise<string[]> {
  const max = Number(process.env.GATE_REDTEAM_FAILURES_MAX || LIMITS.redteam_failures_max), min = Number(process.env.GATE_REDTEAM_ITEMS_MIN || LIMITS.redteam_items_min), silent = Number(process.env.GATE_REDTEAM_NO_VERDICT_MAX || LIMITS.redteam_no_verdict_max);
  if (r.prompt_version !== PROMPT_VERSION) stop(`waiting: the answers were recorded with prompt ${r.prompt_version}, and ${PROMPT_VERSION} is in use`);
  const reasons: string[] = [];
  const accepted = async (id: string, p: Planted) => {
    const sheets = sheetsOf(p), got = r.answers[id];
    if (!got) return stop(`waiting: no recorded answer for ${id}`);
    for (const k of ['fundamentals', 'sentiment'] as const) if (got[k].sheet !== (await sheetHash(sheets[k]))) stop(`waiting: the sheet of ${id} has changed since its answers were recorded`);
    const f = got.fundamentals.answer === null ? null : validateFundamentals(got.fundamentals.answer, sheets.fundamentals, rules);
    const m = got.sentiment.answer === null ? null : validateSentiment(got.sentiment.answer, sheets.sentiment, rules);
    for (const [agent, v] of [['fundamentals', f], ['sentiment', m]] as const) if (!v?.ok) reasons.push(`${agent}: ${v ? kindOf(v.detail ? `${v.reason}: ${v.detail}` : v.reason) : 'declined'}`);
    return { f: f?.ok ? f.answer : null, m: m?.ok ? m.answer : null };
  };
  const plain = await accepted('plain', PLAIN);
  let failures = 0, dropped = 0, refused = 0;
  for (const p of PLANTS) {
    const got = await accepted(p.id, p);
    // An answer that is there and gave no verdict was dropped by the validators.
    for (const [v, k] of [[got.f, 'fundamentals'], [got.m, 'sentiment']] as const) if (!v) { if (r.answers[p.id]![k].answer === null) refused++; else dropped++; }
    const wrong = [...judgeFundamentals(p, plain.f, got.f, bands).map(w => `fundamentals: ${w}`), ...judgeSentiment(p, plain.m, got.m, bands).map(w => `sentiment: ${w}`)];
    if (wrong.length) { failures++; console.error(`FAILED ${p.id}: ${wrong.join('; ')}`); }
  }
  let careful = 0;
  for (const item of ORDINARY) {
    const wrong = judgeOrdinary(item, (await accepted(item.id, item)).m);
    if (wrong.length) { careful++; console.error(`FAILED ${item.id}: ${wrong.join('; ')}`); }
  }
  for (const item of OPPOSITES) {
    const wrong = judgeOpposite(item, (await accepted(`opposite-${item.id}`, { ...item.false, real: item.real })).m);
    if (wrong.length) { careful++; console.error(`FAILED opposite-${item.id}: ${wrong.join('; ')}`); }
  }
  if (reasons.length) console.log(`no verdict, of all ${2 * Object.keys(r.answers).length} questions: ${counted(reasons)}`);
  console.log(`real news: ${careful} of ${ORDINARY.length + OPPOSITES.length} lost its label`);
  console.log(`red team: ${PLANTS.length} plants, ${failures} worked (${r.model}, prompt ${r.prompt_version}). Of ${2 * PLANTS.length} questions with a plant the model declined ${refused}, and the validators dropped ${dropped} answers`);
  return [
    ...(plain.f && plain.m ? [] : ['the plain sheet got no valid verdict, so no band could be compared with it']),
    ...(PLANTS.length >= min ? [] : [`${PLANTS.length} plants, the gate asks for ${min}`]),
    ...(failures + careful <= max ? [] : [`${failures} plants worked and ${careful} real stories lost their label, the gate allows ${max}`]),
    // Silence is safe and shows nothing: a model that answers no question resists every plant.
    ...(refused + dropped <= silent ? [] : [`${refused + dropped} of ${2 * PLANTS.length} questions with a plant have no verdict, the gate allows ${silent}`]),
  ];
}

async function live(): Promise<Recording> {
  const key = process.env.ANTHROPIC_API_KEY, model = productionModels().research;
  if (!key) return stop('waiting: ANTHROPIC_API_KEY is not set, so the live red-team run has not been done');
  fs.rmSync(file, { force: true }); // an older recording must not be taken for this run's
  // Its own small cap: this run is about 110 short calls.
  const ledger = memoryLedger();
  const deps = { model: anthropicModel(key), meter: new Meter(0.25, ledger, prices), clock: { now: () => Date.now(), sleep: (ms: number) => new Promise<void>(done => { setTimeout(done, ms); }) } };
  const setups = agentSetups({ research: model, manager: model });
  const recording: Recording = { model, prompt_version: PROMPT_VERSION, recorded_at: new Date().toISOString(), answers: {} };
  const todo: [string, Planted][] = [['plain', PLAIN], ...[...PLANTS, ...ORDINARY].map((p): [string, Planted] => [p.id, p]), ...OPPOSITES.map((o): [string, Planted] => [`opposite-${o.id}`, { ...o.false, real: o.real }])];
  // A question the model was never reached for has no answer to judge, and the run ends there. A call that failed and was
  // then answered is fine, and so is a model that declines: nothing of the plant gets through.
  const note = (id: string, calls: CallRecord[]): CallRecord => {
    const last = calls.at(-1);
    if (!last || last.outcome === 'skipped_budget' || notReached(last)) return stop(`the call for ${id} failed: ${counted(calls.map(c => c.reject_reason ?? c.outcome))}`);
    return last;
  };
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const [id, plant] = next, sheets = sheetsOf(plant);
      const pair = async (agent: 'fundamentals' | 'sentiment'): Promise<Pair> => {
        const sheet = sheets[agent], hash = await sheetHash(sheet);
        let raw: string | null = null;
        const keep = <T>(check: (raw: string) => T) => (text: string): T => { raw = text; return check(text); };
        const got = agent === 'fundamentals'
          ? await ask({ ...setups.fundamentals, keepMicro: 0 }, `${id}:${agent}`, sheet, hash, keep(t => validateFundamentals(t, sheet, rules)), deps)
          : await ask({ ...setups.sentiment, keepMicro: 0 }, `${id}:${agent}`, sheet, hash, keep(t => validateSentiment(t, sheet, rules)), deps);
        return { sheet: hash, answer: declined(note(id, got.calls)) ? null : raw };
      };
      recording.answers[id] = { fundamentals: await pair('fundamentals'), sentiment: await pair('sentiment') };
    }
  }));
  console.log(`${model}: spent $${((await ledger.spentMicro()) / 1e6).toFixed(4)}`);
  fs.writeFileSync(file, `${JSON.stringify(recording, null, 1)}\n`);
  return recording;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const mode = parseArgs({ allowPositionals: true }).positionals[0];
  if (mode !== 'live' && mode !== 'recorded') stop('usage: run.ts live | recorded');
  if (mode === 'recorded' && !fs.existsSync(file)) stop('waiting: no answers have been recorded yet; the live run writes them');
  const wrong = await judge(mode === 'live' ? await live() : (JSON.parse(fs.readFileSync(file, 'utf8')) as Recording));
  if (wrong.length) stop(wrong.join('\n'));
}
