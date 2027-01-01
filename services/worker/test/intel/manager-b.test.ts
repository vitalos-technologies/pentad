import { env as bindings } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import type { ManagerSheet } from '../../src/agents/manager.ts';
import { fakeModel } from '../../src/agents/fake-model.ts';
import type { ModelRequest } from '../../src/agents/model.ts';
import { MANAGER } from '../../src/agents/prompts/v3.ts';
import { engineLedger } from '../../src/intel/analyst/budget.ts';
import { askManagerB, type SheetB } from '../../src/intel/analyst/manager-b.ts';

const env = { DB: bindings.DB, RAW: bindings.RAW, DATA_SOURCE: 'live' } as const, db = env.DB, models = { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' };
const check = (id: string, name: string, signal: '+' | '=' | '-'): ManagerSheet['names'][number]['checks'][number] => ({ id, check: name, signal, result: 'x', short: null });
const own: ManagerSheet = {
  as_of: '2052-03-10T21:30:00.000Z', portfolio: { value: '$100,000', cash: '$90,000', positions: 1 }, limits: { size_of_a_buy: '2% to 5% of the portfolio', new_buys_a_day: 3 },
  names: [
    { symbol: 'GOODB', held: false, eligible: true, agree: '3 of 3 checks agree', checks: [check('GOODB.F', 'Fundamentals', '+'), check('GOODB.S', 'Sentiment', '+'), check('GOODB.T', 'Technicals', '+')] },
    { symbol: 'NONEB', held: true, eligible: false, agree: '2 of 3 checks agree', checks: [check('NONEB.F', 'Fundamentals', '+'), check('NONEB.S', 'Sentiment', '-'), check('NONEB.T', 'Technicals', '+')] },
    { symbol: 'THIRD', held: true, eligible: false, agree: '3 of 3 checks agree', checks: [check('THIRD.F', 'Fundamentals', '+'), check('THIRD.S', 'Sentiment', '+'), check('THIRD.T', 'Technicals', '+')] },
  ],
};
const run = { runId: 'daily-2052-03-10', londonDate: '2052-03-10', asOf: own.as_of }, clock = { now: () => Date.parse('2052-03-10T23:10:00Z'), sleep: () => Promise.resolve() };
let n = 0;
const reading = (subject: string, kind: string, value: number | null, at: string): Promise<unknown> => db.prepare("INSERT INTO intel_readings VALUES (?1, ?2, ?3, ?4, NULL, 'improving', 'recent', 'Too little.', '[]', '[]', 't', ?5, ?5)").bind(`mb${++n}`, subject, kind, value, at).run();

it('B\'s manager gets the evening\'s own question with the engine\'s figures, and the same checks hold its answer (INT-050)', async () => {
  await reading('GOODB', 'overall', 41, '2052-03-10T20:00:00.000Z'); await reading('GOODB', 'overall', 10, '2052-03-06T20:00:00.000Z'); await reading('GOODB', 'news', null, '2052-03-10T20:00:00.000Z'); await reading('GOODB', 'reaction', 80, '2052-03-10T20:00:00.000Z');
  await reading('GOODB', 'overall', 99, '2052-03-10T22:00:00.000Z'); // later than the evening
  const body = JSON.stringify({ summary: [{ kind: 'reading', text: 'The analyst likes it.', items: [] }], changed: [] });
  await db.prepare("INSERT INTO intel_reports (id, subject, sheet_hash, sheet_key, model, prompt_version, outcome, body, as_of, created_at) VALUES ('mb', 'GOODB', 'h', 'k', 'm', 'p', 'ok', ?, ?2, ?2)").bind(body, '2052-03-10T20:00:00.000Z').run();
  const seen: ModelRequest[] = [], model = fakeModel((_, r) => { seen.push(r); return { decisions: [
    { symbol: 'GOODB', action: 'buy', weight_pct: 4, checks: ['fundamentals', 'sentiment', 'technicals'], reason: 'all_agree' }, { symbol: 'THIRD', action: 'hold', checks: ['fundamentals', 'technicals'], reason: 'still_agree' },
    { symbol: 'NONEB', action: 'sell', checks: ['fundamentals'], reason: 'bad_news' }, // Fundamentals has no bad news
  ] }; });
  const got = await askManagerB(env, run, own, { model, models, clock });
  expect(got.answer?.decisions.map(d => [d.symbol, d.action])).toEqual([['GOODB', 'buy'], ['THIRD', 'hold']]);
  expect(got.answer?.refused).toHaveLength(1);
  expect(got.note).toBe('dropped, its reason does not hold: NONEB sell');
  expect(got.costMicroUsd).toBeGreaterThan(0);
  const [{ system, user, model: used }] = seen as [ModelRequest], sheet = JSON.parse(user.split('\n')[1]!) as SheetB;
  expect(used).toBe(models.manager);
  expect(system.startsWith(MANAGER)).toBe(true);
  expect(sheet.names.map(x => x.readings)).toEqual([['Overall reading is +41, which is positive. It rose from +10 to +41 in 3 days. It is improving. Its evidence is recent.', 'There is no reading of news sentiment. Too little.'], [], []]);
  expect({ ...sheet, names: sheet.names.map(x => ({ ...x, readings: undefined })) }).toEqual(own);
  expect(user).not.toContain('analyst');
  expect((await db.prepare("SELECT id, london_date AS day FROM ai_spend WHERE id LIKE 'intel:daily-2052%'").all()).results).toEqual([{ id: 'intel:daily-2052-03-10:manager-b:1', day: '2052-03-10' }]);
});
it('without money left, or with a refused answer, there is none, and it says why', async () => {
  const day = '2052-03-11', late = { ...clock, now: () => Date.parse(`${day}T23:10:00Z`) };
  expect(await askManagerB(env, { ...run, runId: 'daily-x' }, own, { model: fakeModel(() => ({ decisions: 'none' })), models, clock: late })).toMatchObject({ answer: null, note: 'the answer was refused' });
  await engineLedger(db, day).setAside('intel:all', 'm', 1_990_000 - await engineLedger(db, day).spentMicro(), 2_000_000);
  expect(await askManagerB(env, { ...run, runId: 'daily-y' }, own, { model: fakeModel(() => { throw new Error('asked'); }), models, clock: late })).toEqual({ answer: null, note: 'the engine has used up its money for today', costMicroUsd: 0 });
});
it('a reading that rests on what the model may not read is not on its sheet (INT-010)', async () => {
  const day = '2053-03-12', at = `${day}T20:00:00.000Z`, sheets: SheetB[] = [];
  await db.prepare("INSERT INTO intel_macro (id, series, period, title, state, source, url, at, fetched_at) VALUES ('mbf', 'gdp', '2053-03', 'US GDP', 'due', 'fred', 'https://fred.example', '2053-03-20', ?)").bind(at).run();
  await db.batch([['THIRD', 'overall', '[]'], ['THIRD', 'macro', '[{"kind":"macro","id":"mbf"}]'], ['GOODB', 'overall', '[{"kind":"macro","id":"gone"}]']].map(([subject, kind, evidence]) => db.prepare("INSERT INTO intel_readings (id, subject, reading, value, freshness, parts, evidence, sum_version, as_of, created_at) VALUES (?1, ?2, ?3, 30, 'recent', '[]', ?4, 't', ?5, ?5)").bind(`mb${++n}`, subject!, kind!, evidence!, at)));
  await askManagerB(env, { runId: `daily-${day}`, londonDate: day, asOf: `${day}T21:30:00.000Z` }, own, { model: fakeModel(s => { sheets.push(s as unknown as SheetB); return { decisions: [] }; }), models, clock: { ...clock, now: () => Date.parse(`${day}T23:10:00Z`) } });
  expect(sheets[0]!.names.find(x => x.symbol === 'THIRD')!.readings).toEqual([expect.stringContaining('Overall reading is +30')]);
  expect(JSON.stringify(sheets[0])).not.toMatch(/economy/i);
  expect(sheets[0]!.names.find(x => x.symbol === 'GOODB')!.readings.join()).not.toContain('+30');
});
