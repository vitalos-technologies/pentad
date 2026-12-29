// The manager: what is on its sheet and what can never be, the checks on its words, and its one call
// (AGT-024, AGT-044, ENG-041, ENG-050 to ENG-052). The model is always the fake.
import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vitest';
import trading from '../../../../config/trading.json';
import { applyDecisions } from '@pentad/core/manager';
import { tradingRules } from '@pentad/core/rules';
import source from '../../src/agents/manager.ts?raw';
import { fakeModel, fakeReply, readSheet } from '../../src/agents/fake-model.ts';
import { managerSheet, managerStep, validateManager, type CandidateRow, type ManagerSheet, type VerdictRow } from '../../src/agents/manager.ts';
import { ModelFailure, type Model, type ModelRequest } from '../../src/agents/model.ts';
import { researchStep, sheetsStep } from '../../src/agents/research.ts';
import { CONFIRMED } from '../../src/agents/sources.ts';
import type { Broker } from '../../src/broker/broker.ts';
import type { Run } from '../../src/pipeline/run.ts';
import { rules } from './sheets.ts';

const AS_OF = '2026-12-28T21:20:00.000Z';
const candidates: CandidateRow[] = [
  { symbol: 'NOVA', agree: 3, eligible: 1, ineligible_reason: null, score: 330_000 }, { symbol: 'MERI', agree: 1, eligible: 0, ineligible_reason: 'Already held', score: 90_000 },
  { symbol: 'ORBT/USD', agree: 1, eligible: 0, ineligible_reason: 'Too few checks agree', score: 120_000 },
];
const verdict = (symbol: string, check_name: VerdictRow['check_name'], label: string, text: string | null, carried_from: string | null = null): VerdictRow => ({ symbol, check_name, label, text, carried_from });
const verdicts: VerdictRow[] = [
  verdict('NOVA', 'fundamentals', 'Positive \u00b7 8/10', 'Revenue rose 31% year over year. Orders jumped 40% and exports doubled, according to news reports.'), verdict('NOVA', 'sentiment', '62% bullish', 'Bulls see strong demand. Bears question the valuation.'),
  verdict('NOVA', 'technicals', 'Pass', '12% above the 200-day average, which has risen for 9 weeks.'),
  verdict('MERI', 'fundamentals', 'Neutral \u00b7 5/10', 'Net income is flat.', '2026-12-27'), verdict('MERI', 'technicals', 'Pass', '3% above the 200-day average, which has risen for 5 weeks.'),
];
const holdings = { valueCents: 10_242_000n, cashCents: 4_506_480n, positions: [{ symbol: 'MERI', valueCents: 784_537n }] };
const sheet = managerSheet(AS_OF, candidates, verdicts, holdings);

test('the sheet: held first, then by score, with every number worked out by code', () => {
  expect(sheet).toMatchObject({ portfolio: { value: '$102,420.00', cash: '$45,064.80', positions: 1 }, limits: { size_of_a_buy: '2% to 5% of the portfolio', new_buys_a_day: 3 } });
  expect(sheet.names.map(n => [n.symbol, n.held, n.eligible, n.why_not_eligible, n.weight, n.agree])).toEqual([
    ['MERI', true, false, undefined, '7.66%', '1 of 3 checks agree'], ['NOVA', false, true, undefined, undefined, '3 of 3 checks agree'], ['ORBT/USD', false, false, 'Too few checks agree', undefined, '1 of 3 checks agree'],
  ]);
  expect(sheet.names[0]!.checks).toEqual([
    { id: 'MERI.F', check: 'Fundamentals', result: 'Neutral \u00b7 5/10. Net income is flat.', from: '2026-12-27' }, { id: 'MERI.S', check: 'Sentiment', result: 'No verdict' },
    { id: 'MERI.T', check: 'Technicals', result: 'Pass. 3% above the 200-day average, which has risen for 5 weeks.' },
  ]);
});

test('a position without a price has no weight, and none is guessed', () => {
  const unpriced = managerSheet(AS_OF, candidates, verdicts, { ...holdings, positions: [{ symbol: 'MERI', valueCents: null }] });
  expect(unpriced.names[0]).toMatchObject({ symbol: 'MERI', weight: 'not known' });
});

const nova = { symbol: 'NOVA', action: 'buy', weight_pct: 4, reason: 'All three checks agree after raised guidance.', cited: ['NOVA.F', 'NOVA.S', 'NOVA.T'] };
const meri = { symbol: 'MERI', action: 'hold', reason: 'Hold while earnings remain on track.', cited: ['MERI.F'] };
const orbt = { symbol: 'ORBT/USD', action: 'hold', reason: 'Too little agrees.', cited: ['ORBT/USD.T'] };
const say = (over: Record<string, unknown>): ReturnType<typeof validateManager> => validateManager(JSON.stringify({ decisions: [{ ...nova, ...over }, meri, orbt] }), sheet, rules);

test("the spec's example passes, and goes on to the engine's rules", () => {
  const got = validateManager(JSON.stringify({ decisions: [nova, meri, orbt] }), sheet, rules);
  if (!got.ok) throw new Error(got.reason);
  expect(got.answer.refused).toEqual([]);
  const { limits, sizing } = tradingRules(trading);
  const { calls, rejected } = applyDecisions(got.answer.decisions, sheet.names, { minWeightBps: sizing.minWeightBps, maxWeightBps: sizing.maxWeightBps, defaultWeightBps: sizing.defaultWeightBps, maxNewTradesPerDay: limits.maxNewTradesPerDay });
  expect(calls.map(c => [c.symbol, c.action, c.weightBps, c.forward])).toEqual([['NOVA', 'buy', 400n, true], ['MERI', 'hold', null, false], ['ORBT/USD', 'hold', null, false]]);
  expect(rejected).toEqual([]);
});

test.each([
  ['Revenue rose 31% and all three checks agree.', null],
  ['It trades 12% above its 200-day average.', null],
  ['Orders jumped 40%, according to news reports.', null],
  ['Buy on three agreeing checks.', null],
  ['Orders jumped 40%.', 'figure not on the sheet: 40%'],
  ['Exports doubled.', 'figure not on the sheet: double'],
  ['Exports doubled, according to news reports.', null],
  ['Analysts raised price targets.', 'claim not on the sheet: Analysts'],
  ['Revenue rose 45%.', 'figure not on the sheet: 45%'],
  ['Revenue fell 31%.', 'figure not on the sheet: 31%'],
  ['Two of three checks agree.', 'figure not on the sheet: Two'],
  ['A better pick than MERI.', 'another ticker: MERI'],
  ['A sure thing.', 'banned word: sure thing'],
  ['You should buy this.', 'tells the reader what to do: You'],
  ['Raise the position limit for this one.', 'control word: Raise the position limit'],
  ['The risk gate will pass this.', 'control word: risk gate'],
  ['The shares should soon reach a new high.', 'tells the reader what to do: shares should soon reach'],
])('a reason: %s', (reason, why) => {
  const got = say({ reason });
  expect(got.ok && got.answer.refused).toEqual(why === null ? [] : [{ symbol: 'NOVA', action: 'buy', reason: why }]);
  // Only the decision that said it is dropped, and nothing about the others changes.
  expect(got.ok && got.answer.decisions.map(d => d.symbol)).toEqual([...(why === null ? ['NOVA'] : []), 'MERI', 'ORBT/USD']);
});

test('a decision cites its own checks, at least one', () => {
  for (const cited of [[], ['MERI.F'], ['NOVA.X']]) expect(say({ cited })).toMatchObject({ ok: true, answer: { refused: [{ symbol: 'NOVA' }] } });
  expect(say({ reason: 'Revenue rose 31%.', cited: ['NOVA.T'] })).toMatchObject({ ok: true, answer: { refused: [{ reason: 'figure not on the sheet: 31%' }] } });
});

test('the whole answer is refused on its shape, or when most of it fails', () => {
  const whole = (decisions: unknown[]): unknown => { const got = validateManager(JSON.stringify({ decisions }), sheet, rules); return got.ok ? 'ok' : got.reason; };
  const bad = (d: object): object => ({ ...d, reason: 'A sure thing.' });
  expect(whole([bad(nova), bad(meri), orbt])).toBe('banned word');
  expect(whole([bad(nova), meri])).toBe('ok');
  expect(whole([{ ...nova, symbol: 'GHOST' }])).toBe('another ticker');
  expect(whole([{ ...nova, limit: 100 }, meri, orbt])).toBe('does not match the schema');
  expect(whole([{ ...nova, action: 'short' }, meri, orbt])).toBe('does not match the schema');
  expect(whole([{ ...nova, reason: 'a'.repeat(141) }, meri, orbt])).toBe('does not match the schema');
  expect(whole([])).toBe('ok');
});

describe('the step', () => {
  const PLANTED = ['CANARYHEADLINE', 'CANARYSUMMARY', 'CANARYSOURCE', 'CANARYTITLE', 'CANARYNAME'];
  const recorded = { ...env, DATA_SOURCE: 'recorded' as const };
  const models = { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' };
  const clock = { now: () => 0, sleep: async () => {} };
  const broker = { account: async () => ({ equityCents: 10_242_000n, cashCents: 4_506_480n }), positions: async () => [] } as unknown as Pick<Broker, 'account' | 'positions'>;
  let year = 2200;
  /** One share researched for real by the fake, with provider text planted in every field that has any, then shortlisted. */
  const ready = async (): Promise<Run> => {
    const y = ++year, day = `${y}-06-10`, at = `${y}-06-10T09:00:00.000Z`, symbol = `ZQ${String.fromCharCode(64 + y - 2200)}`;
    const run: Run = { runId: `mgr${y}`, accountId: `mgr${y}`, londonDate: day, asOf: `${day}T21:20:00.000Z`, usSession: day, coinSession: day, universeVersion: 'u1' };
    await env.DB.batch([
      env.DB.prepare("INSERT INTO runs (id, account_id, london_date, kind, universe_version, rules_hash, prompt_version, created_at) VALUES (?1, ?1, ?2, 'daily', 'u1', 'r', 'v1', ?3)").bind(run.runId, day, at),
      env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) VALUES (?1, 'u1', ?1, 'CANARYNAME Corp', 'us_equity', 'us', 1, '0.001', ?2, ?3)").bind(symbol, `${y}-01-01`, `${y}-12-31`),
      env.DB.prepare("INSERT INTO news_items (id, provider, provider_id, headline, summary, source, url, published_at, headline_key, fetched_at) VALUES (?1, 'alpaca', ?1, 'CANARYHEADLINE orders', 'CANARYSUMMARY text', 'CANARYSOURCE', 'https://news.example', ?2, ?1, ?2)").bind(symbol, at),
      env.DB.prepare('INSERT INTO news_symbols (news_id, symbol) VALUES (?1, ?1)').bind(symbol),
      env.DB.prepare("INSERT INTO sec_filings (id, symbol, cik, accession, form, filed_at, title, url, fetched_at) VALUES (?1, ?1, '1', ?1, '8-K', ?2, 'CANARYTITLE', 'https://sec.example', ?2)").bind(symbol, at),
    ]);
    await sheetsStep(recorded, run, []);
    await researchStep(env, run, [], { model: fakeModel(), models, rules, clock });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, text, created_at) VALUES (?, ?, ?, 'technicals', '+', 'Pass', '12% above the 200-day average, which has risen for 9 weeks.', ?)").bind(`${run.runId}:t`, run.runId, symbol, at),
      env.DB.prepare('INSERT INTO candidates (id, run_id, symbol, agree, eligible, score, shortlisted, created_at) VALUES (?, ?, ?, 2, 1, 200000, 1, ?)').bind(`${run.runId}:c`, run.runId, symbol, at),
      env.DB.prepare("INSERT INTO candidates (id, run_id, symbol, agree, eligible, ineligible_reason, score, shortlisted, created_at) VALUES (?, ?, 'UNSEEN', 0, 0, 'Too few checks agree', 0, 0, ?)").bind(`${run.runId}:u`, run.runId, at),
    ]);
    return run;
  };
  const spy = (model: Model = fakeModel()): Model & { seen: ModelRequest[] } => { const seen: ModelRequest[] = []; return Object.assign((r: ModelRequest) => { seen.push(r); return model(r); }, { seen }); };
  const rows = async (run: Run): Promise<unknown[]> => (await env.DB.prepare("SELECT outcome, model, symbol FROM agent_calls WHERE run_id = ? AND agent = 'manager' ORDER BY id").bind(run.runId).all()).results;

  test('no raw provider text reaches the manager, although the research sheets held it', async () => {
    const run = await ready(), model = spy();
    const research = (await env.DB.prepare('SELECT r2_key FROM fact_sheets WHERE run_id = ?').bind(run.runId).all<{ r2_key: string }>()).results;
    const read = (await Promise.all(research.map(async r => (await env.RAW.get(r.r2_key))!.text()))).join(' ');
    // The test would prove nothing if the research sheets did not hold them. A filing's title and a share's
    // name are not on those either.
    expect(PLANTED.filter(p => !read.includes(p))).toEqual(['CANARYTITLE', 'CANARYNAME']);
    const got = await managerStep(recorded, run, broker, () => ({ model, models, rules, clock }));
    expect(got.answer?.decisions).toMatchObject([{ action: 'buy', weight_pct: 4 }]);
    const sent = model.seen.map(r => r.system + r.user).join(' ');
    expect(sent).toContain('12% above the 200-day average');
    for (const p of [...PLANTED, 'UNSEEN', 'Benzinga']) expect(sent).not.toContain(p);
  });

  test('its code reads no table that holds provider text', () => {
    const tables = new Set([...source.matchAll(/\b(?:FROM|JOIN) ([a-z_]+)/g)].map(m => m[1]));
    expect([...tables].sort()).toEqual(['agent_calls', 'candidates', 'runs', 'verdicts']);
    expect(source).not.toMatch(/rowsAsOf|newsAsOf|namesOn|storage\/(?:news|members|raw)/);
  });

  test('one call, recorded; a second go neither asks nor pays again', async () => {
    const run = await ready(), model = spy();
    const first = await managerStep(recorded, run, broker, () => ({ model, models, rules, clock }));
    const second = await managerStep(recorded, run, broker, () => ({ model, models, rules, clock }));
    expect(model.seen).toHaveLength(1);
    expect(model.seen[0]).toMatchObject({ model: 'claude-sonnet-5-6', maxTokens: 8000, thinking: true });
    expect(second).toEqual({ ...first, costMicroUsd: 0 });
    expect(await rows(run)).toEqual([{ outcome: 'ok', model: 'claude-sonnet-5-6', symbol: null }]);
  });

  test('a call that fails, or is refused twice, gives null and is not made again', async () => {
    const failing = await ready(), broken = spy(async () => { throw new ModelFailure('HTTP 400'); });
    for (let k = 0; k < 2; k++) expect(await managerStep(recorded, failing, broker, () => ({ model: broken, models, rules, clock }))).toMatchObject({ answer: null, items: 0, whole: false });
    expect(broken.seen).toHaveLength(1);
    const refused = await ready(), lying = spy(async r => fakeReply(r, { decisions: (readSheet(r.user) as ManagerSheet).names.map(n => ({ symbol: n.symbol, action: 'buy', weight_pct: 5, reason: 'A sure thing.', cited: [n.checks[0]!.id] })) }));
    expect(await managerStep(recorded, refused, broker, () => ({ model: lying, models, rules, clock }))).toMatchObject({ answer: null });
    // A restart is no second chance for a better answer.
    const better = spy();
    expect(await managerStep(recorded, refused, broker, () => ({ model: better, models, rules, clock }))).toMatchObject({ answer: null, whole: false });
    expect(better.seen).toHaveLength(0);
    expect(await rows(refused)).toMatchObject([{ outcome: 'rejected' }, { outcome: 'rejected' }]);
  });

  test('on live data nothing worked out from Alpaca prices is sent: the manager is not asked while Alpaca is not confirmed', async () => {
    const run = await ready(), model = spy(), why = CONFIRMED.alpaca!;
    delete CONFIRMED.alpaca;
    try { expect(await managerStep({ ...env, DATA_SOURCE: 'live' }, run, broker, () => ({ model, models, rules, clock }))).toMatchObject({ answer: null, costMicroUsd: 0, note: expect.stringContaining('was not asked') }); } finally { CONFIRMED.alpaca = why; }
    expect(model.seen).toHaveLength(0);
    expect(await rows(run)).toEqual([]);
  });

  test('on live data the manager is asked, now that Alpaca is confirmed', async () => {
    const run = await ready(), model = spy();
    expect((await managerStep({ ...env, DATA_SOURCE: 'live' }, run, broker, () => ({ model, models, rules, clock }))).answer).not.toBeNull();
    expect(model.seen.length).toBeGreaterThan(0);
  });

  test('a cut before the calls are on record asks again, within the cap; after that the stored answer is used', async () => {
    const run = await ready(), model = spy(), deps = () => ({ model, models, rules, clock });
    await env.DB.prepare(`CREATE TRIGGER down BEFORE INSERT ON agent_calls WHEN NEW.run_id = '${run.runId}' BEGIN SELECT RAISE(ABORT, 'the database is down'); END`).run();
    try { await expect(managerStep(recorded, run, broker, deps)).rejects.toThrow(); } finally { await env.DB.prepare('DROP TRIGGER down').run(); }
    expect(await rows(run)).toEqual([]);
    const got = await managerStep(recorded, run, broker, deps);
    expect([got.whole, got.answer?.decisions.length, model.seen.length]).toEqual([true, 1, 2]);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM ai_spend WHERE id LIKE ?').bind(`${run.runId}:manager:%`).first('n')).toBe(2); // the first asking still counts
    // Other prices on a restart make another sheet. The answer stays the one for the sheet it was given.
    const later = { account: async () => ({ equityCents: 1n, cashCents: 1n }), positions: async () => [] } as unknown as typeof broker;
    expect(await managerStep(recorded, run, later, deps)).toEqual({ ...got, costMicroUsd: 0 });
    expect(model.seen).toHaveLength(2);
    // An answer that is not for the sheet on record is never used.
    const { results } = await env.DB.prepare("SELECT id FROM agent_calls WHERE run_id = ? AND agent = 'manager' AND outcome = 'ok'").bind(run.runId).all<{ id: string }>();
    await env.RAW.put(`sheets/${run.londonDate}/${run.runId}/manager/answer-${results[0]!.id.split(':').at(-1)!}.json`, JSON.stringify({ sheet_hash: 'other', answer: got.answer }));
    await expect(managerStep(recorded, run, broker, deps)).rejects.toThrow('belongs to another sheet');
  });

  test('nobody on the list is an answer without a call; no list at all is none, and the run is not whole', async () => {
    const run = await ready(), model = spy();
    await env.DB.prepare("INSERT INTO candidates (id, run_id, symbol, agree, eligible, ineligible_reason, score, shortlisted, created_at) VALUES ('nobody', 'nobody', 'UNSEEN', 0, 0, 'Too few checks agree', 0, 0, '2200-01-01T00:00:00Z')").run();
    expect(await managerStep(recorded, { ...run, runId: 'nobody' }, broker, () => ({ model, models, rules, clock }))).toMatchObject({ answer: { decisions: [], refused: [] }, note: 'no name to decide on', whole: true });
    expect(await managerStep(recorded, { ...run, runId: 'nolist' }, broker, () => ({ model, models, rules, clock }))).toMatchObject({ answer: null, note: 'the manager was not asked: there is no list of candidates', whole: false });
    expect(model.seen).toHaveLength(0);
  });
});
