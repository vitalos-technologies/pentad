// The manager: what is on its sheet and what can never be, the checks on its words, and its one call
// (AGT-024, AGT-044, ENG-041, ENG-050 to ENG-052). The model is always the fake.
import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vitest';
import trading from '../../../../config/trading.json';
import { applyDecisions } from '@pentad/core/manager';
import { EVENTS_NOT_READ, NEWS_NOT_READ, OLDER_NEWS_NOT_READ, eventStop } from '@pentad/core/events';
import { newsStop } from '@pentad/core/newsstop';
import { tradingRules } from '@pentad/core/rules';
import source from '../../src/agents/manager.ts?raw';
import { fakeModel, fakeReply, readSheet } from '../../src/agents/fake-model.ts';
import { managerSheet, managerStep, storedAnswer, validateManager, type CandidateRow, type ManagerSheet, type VerdictRow } from '../../src/agents/manager.ts';
import { ModelFailure, type Model, type ModelRequest } from '../../src/agents/model.ts';
import { NEWS_NOT_USED } from '../../src/agents/outlets.ts';
import { researchStep, sheetsStep as makeSheets } from '../../src/agents/research.ts';
import { PROMPT_VERSION } from '../../src/agents/setups.ts';
import { CONFIRMED } from '../../src/agents/sources.ts';
import type { Broker } from '../../src/broker/broker.ts';
import type { Run } from '../../src/pipeline/run.ts';
import { REASONS, REASON_KEYS, against, reasonWords, type CheckName, type Checks, type ReasonKey, type Signal } from '../../src/agents/reasons.ts';
import { companyOf, toldWords } from '../../src/agents/write.ts';

/** These tests are about an evening with news, whatever the Owner has decided; the ones without say so. */
const sheetsStep = (env: Parameters<typeof makeSheets>[0], run: Run, held: readonly string[], newsIsUsed = true): ReturnType<typeof makeSheets> => makeSheets(env, run, held, newsIsUsed);

const AS_OF = '2026-12-28T21:20:00.000Z';
const candidates: CandidateRow[] = [
  { symbol: 'NOVA', agree: 3, eligible: 1, ineligible_reason: null, score: 330_000 }, { symbol: 'MERI', agree: 1, eligible: 0, ineligible_reason: 'Already held', score: 90_000 },
  { symbol: 'ORBT/USD', agree: 1, eligible: 0, ineligible_reason: 'Too few checks agree', score: 120_000 },
];
const verdict = (symbol: string, check_name: CheckName, signal: Signal, label: string, text: string | null, short_reason: string | null, carried_from: string | null = null): VerdictRow => ({ symbol, check_name, signal, label, text, short_reason, carried_from });
const verdicts: VerdictRow[] = [
  verdict('NOVA', 'fundamentals', '+', 'Positive \u00b7 8/10', 'Revenue rose 31% year over year.', 'Revenue up 31%'), verdict('NOVA', 'sentiment', '+', '62% bullish', 'Bulls: a news report of strong demand. Bears: a news report of rising costs.', '62% bullish in the news'),
  verdict('NOVA', 'technicals', '+', 'Pass', '12% above the 200-day average, which has risen for 9 weeks.', '12% above a rising 200-day average'),
  verdict('MERI', 'fundamentals', '=', 'Neutral \u00b7 5/10', 'Net income was $71 million.', 'Net income $71 million', '2026-12-27'), verdict('MERI', 'technicals', '+', 'Pass', '3% above the 200-day average, which has risen for 5 weeks.', '3% above a rising 200-day average'),
];
const holdings = { valueCents: 10_242_000n, cashCents: 4_506_480n, positions: [{ symbol: 'MERI', valueCents: 784_537n }] };
const sheet = managerSheet(AS_OF, candidates, verdicts, holdings);

test('the sheet: held first, then by score, with every number worked out by code', () => {
  expect(sheet).toMatchObject({ portfolio: { value: '$102,420.00', cash: '$45,064.80', positions: 1 }, limits: { size_of_a_buy: '2% to 5% of the portfolio', new_buys_a_day: 3 } });
  expect(sheet.names.map(n => [n.symbol, n.held, n.eligible, n.why_not_eligible, n.weight, n.agree])).toEqual([
    ['MERI', true, false, undefined, '7.66%', '1 of 3 checks agree'], ['NOVA', false, true, undefined, undefined, '3 of 3 checks agree'], ['ORBT/USD', false, false, 'Too few checks agree', undefined, '1 of 3 checks agree'],
  ]);
  expect(sheet.names[0]!.checks).toEqual([
    { id: 'MERI.F', check: 'Fundamentals', signal: '=', short: 'Net income $71 million', result: 'Neutral \u00b7 5/10. Net income was $71 million.', from: '2026-12-27' }, { id: 'MERI.S', check: 'Sentiment', signal: 'none', short: null, result: 'No verdict' },
    { id: 'MERI.T', check: 'Technicals', signal: '+', short: '3% above a rising 200-day average', result: 'Pass. 3% above the 200-day average, which has risen for 5 weeks.' },
  ]);
});

test('the manager is told nothing of a grave event, of a held name or another, and its "=" stands (ADR-024)', () => {
  const event = (item: string) => ({ state: 'read' as const, events: [{ item, date: '2026-12-03', until: '2027-12-03' }] }), good = { score: 8, summary: 'Revenue rose 31%.', short_reason: 'Revenue up 31%' }, S = tradingRules(trading).signals;
  const base = { symbol: 'MERI', name: 'M', asset_class: 'us_equity' as const, as_of: AS_OF, items: [] };
  const known = (item: string) => ({ files: '8-K' as const, readAt: AS_OF, filings: [{ filedAt: '2026-12-03T22:00:00Z', items: [item] }] }), rules = tradingRules(trading).events;
  const cases = [event('1.03'), event('3.01'), event('4.02'), { state: 'not known' as const }, { state: 'files other forms' as const }];
  for (const told_sec of cases) {
    const v = companyOf(good, { ...base, told_sec }, S), stop = 'events' in told_sec ? eventStop(known(told_sec.events[0]!.item), rules, AS_OF)! : EVENTS_NOT_READ;
    expect(v.text).toContain('SEC'); expect(stop).toContain('SEC'); // it is on record
    const rows = ['MERI', 'NOVA'].flatMap(s => [verdict(s, 'fundamentals', v.signal, v.label, v.text, v.short_reason), verdict(s, 'technicals', '-', 'Fail', '3% below the 200-day average.', '3% below its 200-day average')]);
    const asked = managerSheet(AS_OF, [candidates[1]!, { symbol: 'NOVA', agree: 0, eligible: 0, ineligible_reason: stop, score: 1 }], rows, holdings);
    expect(asked.names.map(n => [n.symbol, n.held, n.checks[0]!.signal, n.checks[0]!.result.endsWith('Revenue rose 31%.')])).toEqual([['MERI', true, v.signal, true], ['NOVA', false, v.signal, true]]);
    expect(JSON.stringify(asked)).not.toMatch(/SEC\b|grave|bankrupt|receivership|delist|relied|filings|1\.03|3\.01|4\.02/);
  }
  // Without a figure there is nothing but the sentence, and it goes too.
  const bare = managerSheet(AS_OF, [candidates[1]!], [verdict('MERI', 'fundamentals', '=', 'No data', toldWords(event('1.03')), null)], holdings);
  expect(bare.names[0]!.checks[0]).toMatchObject({ result: 'No data', short: null });
});

test('of a grave headline the manager is told only that the name is not to be bought: no news goes to a model (ADR-023)', () => {
  const reason = newsStop([{ text: 'Company files for Chapter 11', publishedAt: AS_OF }], tradingRules(trading).newsStop, AS_OF);
  const made = managerSheet(AS_OF, [...candidates, { symbol: 'PIN', agree: 3, eligible: 0, ineligible_reason: reason, score: 300_000 }], verdicts, holdings);
  expect(reason).toContain('bankruptcy');
  expect(made.names.find(n => n.symbol === 'PIN')).toMatchObject({ eligible: false, why_not_eligible: 'Not to be bought for now' });
  expect(JSON.stringify(made)).not.toMatch(/bankruptcy|headline|Chapter/);
  // The very same sheet when the news was not read, and after a word to the SEC: which of them it was, no model learns.
  for (const why of [NEWS_NOT_READ, OLDER_NEWS_NOT_READ, EVENTS_NOT_READ]) expect(managerSheet(AS_OF, [...candidates, { symbol: 'PIN', agree: 3, eligible: 0, ineligible_reason: why, score: 300_000 }], verdicts, holdings)).toEqual(made);
});

test('what a company told the SEC is not told to the manager, only that the name is not to be bought (ADR-024)', () => {
  const pinned = (ineligible_reason: string | null): CandidateRow[] => [...candidates, { symbol: 'PIN', agree: 3, eligible: 0, ineligible_reason, score: 300_000 }];
  for (const known of [null, { files: '8-K' as const, readAt: AS_OF, filings: [{ filedAt: AS_OF, items: ['4.02'] }] }]) {
    const reason = eventStop(known, tradingRules(trading).events, AS_OF), made = managerSheet(AS_OF, pinned(reason), verdicts, holdings);
    expect(reason).toContain('SEC');
    expect(made.names.find(n => n.symbol === 'PIN')).toMatchObject({ held: false, eligible: false, why_not_eligible: 'Not to be bought for now' });
    expect(JSON.stringify(made)).not.toMatch(/SEC|accounts|told/);
  }
});

test('a position without a price has no weight, and none is guessed', () => {
  const unpriced = managerSheet(AS_OF, candidates, verdicts, { ...holdings, positions: [{ symbol: 'MERI', valueCents: null }] });
  expect(unpriced.names[0]).toMatchObject({ symbol: 'MERI', weight: 'not known' });
});

const nova = { symbol: 'NOVA', action: 'buy', weight_pct: 4, checks: ['fundamentals', 'sentiment', 'technicals'], reason: 'all_agree' };
const meri = { symbol: 'MERI', action: 'hold', checks: ['technicals'], reason: 'too_little' };
const orbt = { symbol: 'ORBT/USD', action: 'hold', checks: ['technicals'], reason: 'too_little' };

test("the spec's example passes, code writes its sentences, and it goes on to the engine's rules", () => {
  const got = validateManager(JSON.stringify({ decisions: [nova, meri, orbt] }), sheet);
  if (!got.ok) throw new Error(got.reason);
  expect(got.answer).toEqual({ refused: [], decisions: [
    { symbol: 'NOVA', action: 'buy', weight_pct: 4, reason: 'All three checks agree: revenue up 31%, 62% bullish in the news, 12% above a rising 200-day average.', cited: ['NOVA.F', 'NOVA.S', 'NOVA.T'] },
    { symbol: 'MERI', action: 'hold', weight_pct: null, reason: 'Hold: fewer than two checks agree. In detail: 3% above a rising 200-day average.', cited: ['MERI.T'] },
    { symbol: 'ORBT/USD', action: 'hold', weight_pct: null, reason: 'Hold: fewer than two checks agree.', cited: ['ORBT/USD.T'] },
  ] });
  const { limits, sizing } = tradingRules(trading);
  const { calls, rejected } = applyDecisions(got.answer.decisions, sheet.names, { minWeightBps: sizing.minWeightBps, maxWeightBps: sizing.maxWeightBps, defaultWeightBps: sizing.defaultWeightBps, maxNewTradesPerDay: limits.maxNewTradesPerDay });
  expect(calls.map(c => [c.symbol, c.action, c.weightBps, c.forward])).toEqual([['NOVA', 'buy', 400n, true], ['MERI', 'hold', null, false], ['ORBT/USD', 'hold', null, false]]);
  expect(rejected).toEqual([]);
});

/** Fundamentals, Sentiment and Technicals, in that order. */
const checks = (f: Signal, s: Signal, t: Signal, from?: string): Checks => ({ fundamentals: { signal: f, short: 'Revenue up 31%', ...(from && { from }) }, sentiment: { signal: s, short: null }, technicals: { signal: t, short: null } });
const F: CheckName = 'fundamentals', S: CheckName = 'sentiment', T: CheckName = 'technicals';
test.each<[ReasonKey, 'buy' | 'hold' | 'sell', Checks, CheckName[], boolean]>([
  ['all_agree', 'buy', checks('+', '+', '+'), [F, S, T], true], ['all_agree', 'buy', checks('+', '+', '='), [F, S], false], ['all_agree', 'sell', checks('+', '+', '+'), [F], false],
  ['two_agree', 'buy', checks('+', '=', '+'), [F, T], true], ['two_agree', 'buy', checks('+', '+', '+'), [F, T], false], ['two_agree', 'buy', checks('+', '=', '+'), [F, S], false], ['two_agree', 'buy', checks('+', '=', '='), [F], false],
  ['still_agree', 'hold', checks('+', '=', '+'), [F], true], ['still_agree', 'hold', checks('+', '=', '='), [F], false], ['still_agree', 'buy', checks('+', '=', '+'), [F], false],
  ['checks_differ', 'hold', checks('+', '=', '-'), [F, T], true], ['checks_differ', 'hold', checks('+', '=', '='), [F], false], ['checks_differ', 'hold', checks('+', '=', '-'), [S], false],
  ['too_little', 'hold', checks('+', '=', '='), [S], true], ['too_little', 'hold', checks('+', '+', '='), [F], false],
  ['no_verdict', 'hold', checks('+', 'none', '='), [S], true], ['no_verdict', 'hold', checks('+', '+', '=', '26 December 2026'), [F], true], ['no_verdict', 'hold', checks('+', '+', '='), [F], false],
  ['no_trade', 'hold', checks('+', '+', '='), [F], true], ['no_trade', 'buy', checks('+', '+', '='), [F], false],
  ['trend_failed', 'sell', checks('+', '=', '-'), [T], true], ['trend_failed', 'sell', checks('+', '=', '='), [T], false], ['trend_failed', 'sell', checks('+', '=', '-'), [F], false],
  ['weak_figures', 'sell', checks('-', '=', '+'), [F], true], ['weak_figures', 'sell', checks('=', '=', '+'), [F], false],
  ['bad_news', 'sell', checks('=', '-', '+'), [S], true], ['bad_news', 'sell', checks('=', '+', '+'), [S], false],
  ['two_against', 'sell', checks('-', '-', '+'), [F, S], true], ['two_against', 'sell', checks('-', '=', '+'), [F], false],
])('%s for a %s has to be true of the name: case %#', (key, action, c, chosen, holds) => { expect(against(action, key, chosen, c) === null).toBe(holds); });
test('every reason has a case above that holds and one that does not, and names each check once', () => {
  expect(REASON_KEYS).toHaveLength(11);
  expect([against('hold', 'too_little', [], checks('+', '=', '=')), against('hold', 'too_little', [F, F], checks('+', '=', '='))]).toEqual(['it names no check', 'it names a check twice']);
});
test('two that agree are "both" when only two checks had something to judge, and "two of three" otherwise', () => {
  const said = (over: Partial<Checks['sentiment']>): string => { const c = checks('+', '=', '+'); return reasonWords('two_agree', [F, T], { ...c, sentiment: { ...c.sentiment, ...over } }).split(':')[0]!; };
  expect([said({ silent: true }), said({ signal: 'none' }), said({})]).toEqual(['Both checks agree', 'Both checks agree', 'Two of three checks agree']);
  // From the stored row of an evening without news, through the manager's sheet and its answer.
  const words = (sentiment: VerdictRow): string => {
    const s = managerSheet(AS_OF, [{ symbol: 'NOVA', agree: 2, eligible: 1, ineligible_reason: null, score: 1 }], [verdict('NOVA', F, '+', 'Positive · 8/10', 'x', null), sentiment, verdict('NOVA', T, '+', 'Pass', 'x', null)], { valueCents: 1n, cashCents: 1n, positions: [] });
    const got = validateManager(JSON.stringify({ decisions: [{ symbol: 'NOVA', action: 'buy', weight_pct: 4, checks: [F, T], reason: 'two_agree' }] }), s);
    return got.ok ? got.answer.decisions[0]!.reason : got.reason;
  };
  expect([words(verdict('NOVA', S, '=', 'No data', NEWS_NOT_USED, "News isn't used")), words(verdict('NOVA', S, '=', '50% bullish', 'x', null))]).toEqual(['Both checks agree.', 'Two of three checks agree.']);
});
test('a hold for want of a trade does not make good figures its cause', () => {
  expect(reasonWords('no_trade', [F], checks('+', '+', '='))).toBe('No trade today. The checks it looked at: revenue up 31%.');
  expect(reasonWords('no_trade', [T], checks('+', '=', '-'))).toBe('No trade today. It gave no other reason.');
});
test('a carried check is said to be carried, and no sentence is longer than 140', () => {
  expect(reasonWords('no_verdict', [F], checks('+', 'none', '=', '26 December 2026'))).toBe('Hold: not every check has a verdict of today. In detail: revenue up 31% (Fundamentals is from 26 December 2026).');
  expect(reasonWords('trend_failed', [T], checks('+', '=', '-'))).toBe('The trend check has failed.');
  const long: Checks = { fundamentals: { signal: '+', short: 'A'.repeat(60) }, sentiment: { signal: '+', short: 'B'.repeat(50) }, technicals: { signal: '+', short: 'C'.repeat(40) } };
  for (const key of REASON_KEYS) expect([key, reasonWords(key, [F, S, T], long).length <= 140, REASONS[key].says.length > 0]).toEqual([key, true, true]);
});

test('a decision that does not hold is dropped alone, and what the model made up is on record as unknown', () => {
  const got = validateManager(JSON.stringify({ decisions: [{ ...nova, reason: 'two_agree' }, { ...orbt, symbol: 'CANARY tap here' }, meri, orbt] }), sheet);
  expect(got).toMatchObject({ ok: true, answer: { decisions: [{ symbol: 'MERI' }, { symbol: 'ORBT/USD' }], refused: [{ symbol: 'NOVA', action: 'buy', reason: "the reason does not fit this name's checks" }, { symbol: 'unknown', action: 'hold', reason: 'not on the shortlist' }] } });
  expect(JSON.stringify([got, validateManager(JSON.stringify({ decisions: [{ ...orbt, symbol: 'CANARY' }] }), sheet)])).not.toContain('CANARY');
});

test('the whole answer is refused on its shape, or when most of it fails', () => {
  const whole = (decisions: unknown[]): unknown => { const got = validateManager(JSON.stringify({ decisions }), sheet); return got.ok ? 'ok' : got.reason; };
  const bad = (d: object): object => ({ ...d, reason: 'bad_news' });
  expect(whole([bad(nova), bad(meri), orbt])).toBe('the decisions do not hold');
  expect(whole([bad(nova), meri])).toBe('ok');
  expect(whole([{ ...nova, symbol: 'GHOST' }])).toBe('the decisions do not hold');
  for (const over of [{ limit: 100 }, { action: 'short' }, { reason: 'All three checks agree.' }, { checks: ['NOVA.F'] }]) expect(whole([{ ...nova, ...over }, meri, orbt])).toBe('does not match the schema');
  expect(whole([])).toBe('ok');
});

describe('the step', () => {
  const PLANTED = ['CANARYHEADLINE', 'CANARYSUMMARY', 'CANARYTITLE', 'CANARYNAME'];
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
      env.DB.prepare("INSERT INTO news_items (id, provider, provider_id, headline, summary, source, url, published_at, headline_key, fetched_at) VALUES (?1, 'alpaca', ?1, 'CANARYHEADLINE orders', 'CANARYSUMMARY text', 'Benzinga', 'https://news.example', ?2, ?1, ?2)").bind(symbol, at),
      env.DB.prepare('INSERT INTO news_symbols (news_id, symbol) VALUES (?1, ?1)').bind(symbol),
      env.DB.prepare("INSERT INTO sec_filings (id, symbol, cik, accession, form, filed_at, title, url, fetched_at) VALUES (?1, ?1, '1', ?1, '8-K', ?2, 'CANARYTITLE', 'https://sec.example', ?2)").bind(symbol, at),
    ]);
    await sheetsStep(recorded, run, []);
    await researchStep(env, run, [], { model: fakeModel(), models, clock, newsIsUsed: true });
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
    expect([...PLANTED, 'Benzinga'].filter(p => !read.includes(p))).toEqual(['CANARYTITLE', 'CANARYNAME']);
    const got = await managerStep(recorded, run, broker, () => ({ model, models, clock, newsIsUsed: true }));
    expect(got.answer?.decisions).toHaveLength(1);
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
    const first = await managerStep(recorded, run, broker, () => ({ model, models, clock, newsIsUsed: true }));
    const second = await managerStep(recorded, run, broker, () => ({ model, models, clock, newsIsUsed: true }));
    expect(model.seen).toHaveLength(1);
    expect(model.seen[0]).toMatchObject({ model: 'claude-sonnet-5-6', maxTokens: 8000, thinking: true });
    expect(second).toEqual({ ...first, costMicroUsd: 0 });
    expect(await rows(run)).toEqual([{ outcome: 'ok', model: 'claude-sonnet-5-6', symbol: null }]);
  });

  test('an answer of an earlier prompt, from before a deploy in the middle of the run, counts as none', async () => {
    const run = await ready(), hash = 'h'.repeat(64), stored = async (n: number, version: string): Promise<void> => {
      await env.RAW.put(`sheets/${run.londonDate}/${run.runId}/manager/answer-${n}.json`, JSON.stringify({ sheet_hash: hash, answer: { decisions: [], refused: [] } }));
      await env.DB.prepare("INSERT INTO agent_calls (id, run_id, agent, model, prompt_version, sheet_hash, outcome, created_at) VALUES (?, ?, 'manager', 'm', ?, ?, 'ok', ?)").bind(`${run.runId}:manager:${n}`, run.runId, version, hash, run.asOf).run();
    };
    expect(await storedAnswer(recorded, run)).toBeUndefined();
    await stored(1, 'v2');
    expect(await storedAnswer(recorded, run)).toBeNull();
    await stored(2, PROMPT_VERSION);
    expect(await storedAnswer(recorded, run)).toEqual({ decisions: [], refused: [] });
  });

  test('a call that fails, or is refused twice, gives null and is not made again', async () => {
    const failing = await ready(), broken = spy(async () => { throw new ModelFailure('HTTP 400'); });
    for (let k = 0; k < 2; k++) expect(await managerStep(recorded, failing, broker, () => ({ model: broken, models, clock, newsIsUsed: true }))).toMatchObject({ answer: null, items: 0, whole: false });
    expect(broken.seen).toHaveLength(1);
    const refused = await ready(), lying = spy(async r => fakeReply(r, { decisions: (readSheet(r.user) as ManagerSheet).names.map(n => ({ symbol: n.symbol, action: 'buy', weight_pct: 5, checks: ['technicals'], reason: 'all_agree' })) }));
    expect(await managerStep(recorded, refused, broker, () => ({ model: lying, models, clock, newsIsUsed: true }))).toMatchObject({ answer: null });
    // A restart is no second chance for a better answer.
    const better = spy();
    expect(await managerStep(recorded, refused, broker, () => ({ model: better, models, clock, newsIsUsed: true }))).toMatchObject({ answer: null, whole: false });
    expect(better.seen).toHaveLength(0);
    expect(await rows(refused)).toMatchObject([{ outcome: 'rejected' }, { outcome: 'rejected' }]);
  });

  test('on live data nothing worked out from Alpaca prices is sent: the manager is not asked while Alpaca is not confirmed', async () => {
    const run = await ready(), model = spy(), why = CONFIRMED.alpaca!;
    delete CONFIRMED.alpaca;
    try { expect(await managerStep({ ...env, DATA_SOURCE: 'live' }, run, broker, () => ({ model, models, clock, newsIsUsed: true }))).toMatchObject({ answer: null, costMicroUsd: 0, note: expect.stringContaining('was not asked') }); } finally { CONFIRMED.alpaca = why; }
    expect(model.seen).toHaveLength(0);
    expect(await rows(run)).toEqual([]);
  });

  test('on live data the manager is asked, now that Alpaca is confirmed', async () => {
    const run = await ready(), model = spy();
    expect((await managerStep({ ...env, DATA_SOURCE: 'live' }, run, broker, () => ({ model, models, clock, newsIsUsed: true }))).answer).not.toBeNull();
    expect(model.seen.length).toBeGreaterThan(0);
  });

  test('a cut before the calls are on record asks again, within the cap; after that the stored answer is used', async () => {
    const run = await ready(), model = spy(), deps = () => ({ model, models, clock, newsIsUsed: true });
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
    expect(await managerStep(recorded, { ...run, runId: 'nobody' }, broker, () => ({ model, models, clock, newsIsUsed: true }))).toMatchObject({ answer: { decisions: [], refused: [] }, note: 'no name to decide on', whole: true });
    expect(await managerStep(recorded, { ...run, runId: 'nolist' }, broker, () => ({ model, models, clock, newsIsUsed: true }))).toMatchObject({ answer: null, note: 'the manager was not asked: there is no list of candidates', whole: false });
    expect(model.seen).toHaveLength(0);
  });
});
