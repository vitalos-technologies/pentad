import './all-on.ts';
import { env as bindings } from 'cloudflare:workers';
import { VERSION } from '../../src/intel/analyst/prompt.ts';
import { describe, expect, it } from 'vitest';
import config from '../../../../config/intelligence.json' with { type: 'json' };
import { Statement } from '../../../../packages/shared/schemas/intelligence.ts';
import { fakeModel } from '../../src/agents/fake-model.ts';
import { ModelFailure, type Model } from '../../src/agents/model.ts';
import { LISTS } from '../../src/intel/analyst/answer.ts';
import { engineLedger } from '../../src/intel/analyst/budget.ts';
import { analystJob, marketBrief, type AnalystDeps } from '../../src/intel/analyst/job-analyst.ts';
import type { Sheet } from '../../src/intel/analyst/sheet.ts';
import { Failed, Later } from '../../src/intel/job.ts';
import { cameFrom } from '../helpers.ts';

const env = { DB: bindings.DB, RAW: bindings.RAW, DATA_SOURCE: 'live' } as const, db = env.DB, models = { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' };
type Row = Record<string, string | number | null>;
const add = async (table: string, ...rows: Row[]): Promise<void> => { for (let k = 0; k < rows.length; k += 50) await db.batch(rows.slice(k, k + 50).map(r => db.prepare(`INSERT INTO ${table} (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).bind(...Object.values(r)))); };
let n = 0;
/** Its own days for each test: the tables of the engine let nothing be deleted. */
const inYear = (year: number): { day: string; at: (hour: number, minute?: number, day?: number) => string } => {
  const day = `${year}-03-10`;
  return { day, at: (hour, minute = 0, d = 10) => new Date(Date.UTC(year, 2, d, hour, minute)).toISOString() };
};
const listed = (year: number, ...symbols: string[]): Promise<void> => add('universe_members', ...symbols.map((symbol, k): Row => ({
  id: `${year}:${symbol}`, universe_version: `v${year}`, symbol, name: `${symbol} Works Inc.`, name_source: 'alpaca', asset_class: symbol.includes('/') ? 'crypto' : 'us_equity', grp: symbol.includes('/') ? 'crypto' : 'us', rank: k + 1, qty_step: '1', valid_from: `${year}-03-01`, valid_to: `${year}-04-01`,
})));
const reading = (subject: string, kind: string, value: number | null, at: string, over: Row = {}): Promise<void> => add('intel_readings', { id: `r${++n}`, subject, reading: kind, value, level: null, direction: null, freshness: 'recent', why: value === null ? 'Too little news.' : null, parts: '[]', evidence: '[]', sum_version: 't', as_of: at, created_at: at, ...over });
const event = (symbol: string, at: string, over: Row = {}): Promise<void> => add('intel_events', { id: `e${++n}`, symbol, type: 'contract', direction: 1, weight: 2, lasts_days: 30, confidence: 100, standing: 'confirmed', source: 'sec', ref: `0000-${n}`, url: `https://www.sec.gov/${n}`, detail: 'It signed a contract', announced_at: at, fetched_at: at, ...over });
const story = (symbol: string, seen: string, over: Row = {}): Promise<void> => add('intel_stories', { id: `s${++n}`, symbol, event_type: 'launch', direction: 1, articles: 9, sites: 5, best_standing: 2, tone: 2, lead_url: `https://site.example/${n}`, lead_site: 'site.example', first_seen: seen, last_seen: seen, updated_at: seen, ...over });

/** Says of each reading what it is, and nothing else. */
const plain = (sheet: Sheet): unknown => ({ ...Object.fromEntries(LISTS.map(l => [l, []])), summary: sheet.items.flatMap(i => { const m = /^(.*?) is ([+-]?\d+),/.exec(i.says); return m && i.is === 'worked out' ? [{ kind: 'worked_out', text: `${m[1]!} is ${m[2]!}.`, items: [i.id] }] : []; }).slice(0, 2) });
const asking = (answer: (sheet: Sheet) => unknown = plain): { deps: AnalystDeps; sheets: Sheet[]; models: string[] } => {
  const sheets: Sheet[] = [], used: string[] = [];
  return { sheets, models: used, deps: { models, clock: { now: () => 0, sleep: () => Promise.resolve() }, model: fakeModel((s, r) => { sheets.push(s as unknown as Sheet); used.push(r.model); return answer(s as unknown as Sheet); }) } };
};
const reports = async (like: string): Promise<Row[]> => (await db.prepare('SELECT * FROM intel_reports WHERE id LIKE ? ORDER BY id').bind(like).all<Row>()).results;

describe('which names are asked about (INT-041)', () => {
  it('asks once, again when a reading moved by 15, and not when it moved by less or an old thing was seen again', async () => {
    const y = 2041, { at } = inYear(y), a = asking(), run = (hour: number): Promise<unknown> => analystJob(env, at(hour), a.deps), asked = (): number => a.sheets.length;
    await listed(y, 'AAA', 'QUIET');
    await reading('AAA', 'overall', 30, at(1)); await reading('QUIET', 'overall', null, at(1)); await reading('QUIET', 'risk', 0, at(1), { level: 'low' });
    expect(await run(2)).toMatchObject({ items: 1, dropped: 0, note: '1 names with something new, 1 asked about' });
    expect(a.sheets.map(s => s.subject)).toEqual(['AAA']);
    await reading('AAA', 'overall', 44, at(3)); await reading('AAA', 'risk', 0, at(3), { level: 'low' }); await run(4);
    expect(asked()).toBe(1 + 1); // a first reading of the risk
    await reading('AAA', 'overall', 58, at(5)); await run(6);
    expect(asked()).toBe(2); // 14 from what it was when it was asked about
    await reading('AAA', 'overall', 59, at(7)); await run(8);
    expect(asked()).toBe(3);
    await reading('AAA', 'risk', 2, at(9), { level: 'elevated' }); await run(10);
    expect(asked()).toBe(4);
    await event('AAA', at(11)); await run(12);
    await add('intel_insiders', ...[['sale', 1], ['award', null], ['buy', 0]].map(([kind, planned], k): Row => ({ id: `i${y}${k}`, symbol: 'AAA', accession: `a${k}`, person_key: `p${k}`, person: 'X', code: 'P', role: 'cfo', kind: kind!, planned: planned!, qty: '10', traded_on: `${y}-03-09`, filed_at: at(12 + 2 * k, 30), url: 'https://www.sec.gov/x', fetched_at: at(12 + 2 * k, 30) })));
    await run(13); await run(15);
    expect(asked()).toBe(5); // a sale that a plan had set, and an award: nothing new
    await run(17);
    expect(asked()).toBe(6);
    await story('AAA', at(18), { sites: 1, best_standing: 1 }); await run(19);
    expect(asked()).toBe(6);
    await story('AAA', at(20)); await run(21); await run(22);
    expect(asked()).toBe(7);
  });

  it('takes the held first, then pinned, proposed, opportunities and the rest, and no more in an hour than the setting says', async () => {
    const y = 2042, { at, day } = inYear(y), a = asking(), rest = Array.from({ length: config.ai.max_names_per_hour }, (_, k) => `R${String(k).padStart(2, '0')}`);
    await listed(y, ...rest, 'HELD', 'PINNED', 'WANTED', 'CHANCE', 'BTC/USD');
    for (const s of [...rest, 'HELD', 'PINNED', 'WANTED', 'CHANCE', 'BTC/USD']) await reading(s, 'overall', 20, at(1));
    await event('R07', at(1));
    await add('accounts', { id: 'own', owner_email: 'owner@example.invalid', created_at: '2000' });
    await add('equity_snapshots', { id: 'snap', account_id: 'own', taken_at: at(0), reason: 'close', value_cents: 10_000_000, cash_cents: 1, invested_cents: 1, positions_json: JSON.stringify([{ symbol: 'HELD', qty: '3', price: '10', value_cents: 600_000 }]), created_at: at(0) });
    await add('watchlist_items', { account_id: 'own', slot: 1, symbol: 'PINNED', updated_at: 'x' });
    await cameFrom(db, 'r', 'own');
    await add('proposals', { id: 'p1', run_id: 'r', account_id: 'own', call_id: 'c', symbol: 'WANTED', side: 'buy', qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', created_at: day });
    await add('intel_findings', { id: 'f1', kind: 'opportunity', subject: 'CHANCE', level: 'moderate', strength: 40, body: '{}', opened_at: at(1), changed_at: at(1) });
    const got = await analystJob(env, at(2), a.deps), order = a.sheets.map(s => s.subject);
    expect(order.slice(0, 5)).toEqual(['HELD', 'PINNED', 'WANTED', 'CHANCE', 'R07']);
    expect([order.length, got.items]).toEqual([25, 25]);
    expect(got.note).toBe('30 names with something new, 25 asked about; 5 wait');
    // How large a part it is, and no amount.
    expect(a.sheets[0]!.items.find(i => i.id === 'H1')).toEqual({ id: 'H1', is: 'confirmed', says: 'The Owner holds this name. It is a large part of the portfolio.' });
    expect(JSON.stringify(a.sheets[0])).not.toMatch(/6,?000|100,?000|"qty"/);
    // A second go in the same hour asks about nobody more; the next hour takes those who waited.
    expect(await analystJob(env, at(2, 40), a.deps)).toMatchObject({ items: 0 });
    await analystJob(env, at(3), a.deps);
    expect(a.sheets.slice(25).map(s => s.subject).sort()).toEqual(rest.slice(-5));
    expect((await reports(`${y}-03-10-02-BTC%`))[0]).toMatchObject({ id: `${y}-03-10-02-BTC-USD`, subject: 'BTC/USD', outcome: 'ok' });
  });

  it('sends no sheet that says what the last one said', async () => {
    const y = 2043, { at } = inYear(y), a = asking();
    await listed(y, 'SAME'); await reading('SAME', 'overall', 20, at(1));
    await analystJob(env, at(2), a.deps);
    await reading('SAME', 'overall', 40, at(3)); await reading('SAME', 'overall', 20, at(4)); await story('SAME', at(3), { updated_at: at(9) }); // there and back; and a story that comes in later
    expect(await analystJob(env, at(5), a.deps)).toMatchObject({ items: 0, note: '0 names with something new, 0 asked about' });
    await event('SAME', at(5, 30), { source: 'somebody-new' }); // the register doesn't know it, so it can't be on the sheet
    expect(await analystJob(env, at(6), a.deps)).toMatchObject({ items: 0, note: '1 names with something new, 0 asked about; 1 with the same sheet' });
    expect(a.sheets).toHaveLength(1);
  });
});

describe('what is read and what is kept', () => {
  it('keeps the report with what stands behind each statement, the sheet, and nothing that came later', async () => {
    const y = 2044, { at } = inYear(y), a = asking();
    await listed(y, 'KEPT', 'PEER');
    await reading('KEPT', 'overall', -30, at(1), { parts: '[{"label":"News","value":"-30"}]' }); await reading('KEPT', 'overall', 5, at(1, 0, 6)); await reading('KEPT', 'news', 90, at(9));
    await reading('PEER', 'overall', 44, at(1));
    await event('KEPT', at(1), { ref: 'with-page' }); await event('KEPT', at(1), { ref: 'with-page', type: 'launch' }); await event('KEPT', at(1), { type: 'dividend', fetched_at: at(9) });
    await story('KEPT', at(1), { updated_at: at(9) });
    const page = new Response(JSON.stringify({ release: 'KEPT Works Inc. won an order worth $40 million.', page: 'Item 8.01 Other events.' })).body!.pipeThrough(new CompressionStream('gzip'));
    await env.RAW.put('intel/filings/with-page.json.gz', await new Response(page).arrayBuffer());
    await analystJob(env, at(2), { ...a.deps, linksOf: s => (s === 'KEPT' ? [{ symbol: 'PEER', how: 'competitor' }] : []) });
    const sheet = a.sheets.find(s => s.subject === 'KEPT')!, says = sheet.items.map(i => i.says).join('\n');
    expect(sheet).toMatchObject({ name: 'KEPT', about: 'a company', as_of: at(2) });
    expect(says).toContain('Overall reading is -30, which is negative. It fell from +5 to -30 in 3 days');
    expect(says).toContain('PEER: overall reading is +44');
    expect(says).not.toMatch(/\+90|dividend|A story/);
    expect(sheet.items.filter(i => i.text?.includes('$40 million'))).toHaveLength(1);
    const [row] = await reports(`${y}-%-KEPT`), body = JSON.parse(row!.body as string) as Record<string, unknown[]>;
    expect(row).toMatchObject({ id: `${y}-03-10-02-KEPT`, subject: 'KEPT', outcome: 'ok', kept: 1, dropped: 0, model: 'claude-haiku-5-5', prompt_version: VERSION, as_of: at(2) });
    expect(row!.cost_micro_usd).toBeGreaterThan(0);
    expect(Object.keys(body)).toEqual([...LISTS]);
    expect(body.summary!.map(s => Statement.parse(s))).toEqual([{ kind: 'worked_out', text: 'Overall reading is -30.', items: [{ label: 'Overall reading: -30', source: 'Pentad', url: null }] }]);
    expect(await (await env.RAW.get(row!.sheet_key as string))!.json()).toMatchObject({ sheet: { subject: 'KEPT' }, refs: { E1: { source: 'SEC EDGAR' } } });
  });

  it('writes down an answer that was refused, shows none of it and does not ask every hour again', async () => {
    const y = 2045, { at } = inYear(y), a = asking(s => ({ ...(plain(s) as object), bull: [{ kind: 'fact', text: 'Profit doubled.', items: ['R1'] }] }));
    await listed(y, 'BADLY'); await reading('BADLY', 'overall', 20, at(1));
    expect(await analystJob(env, at(2), a.deps)).toMatchObject({ items: 0, dropped: 1, note: '1 names with something new, 1 asked about; 1 answers refused' });
    expect(await reports(`${y}-%`)).toMatchObject([{ outcome: 'rejected', body: null, kept: 0, dropped: 1 }]);
    expect(a.sheets).toHaveLength(2); // one clean second try
    expect(await (await env.RAW.get(`intel/sheets/${y}-03-10/${y}-03-10-02-BADLY-dropped.json`))!.json()).toMatchObject({ tries: [{ dropped: [{ list: 'bull' }] }, { dropped: [{ list: 'bull' }] }] });
    await analystJob(env, at(3), a.deps);
    expect(a.sheets).toHaveLength(2);
  });

  it('goes on with the others when one name fails, and tries that one again in the next hour', async () => {
    const y = 2046, { at } = inYear(y), a = asking(), broken: Model = r => (r.user.includes('"FAILS"') ? Promise.reject(new ModelFailure('overloaded')) : a.deps.model(r));
    await listed(y, 'FAILS', 'WORKS'); await reading('FAILS', 'overall', 20, at(1)); await reading('WORKS', 'overall', 20, at(1));
    expect(await analystJob(env, at(2), { ...a.deps, model: broken })).toMatchObject({ items: 1, dropped: 1 });
    expect(await analystJob(env, at(3), a.deps)).toMatchObject({ items: 1, note: '1 names with something new, 1 asked about' });
  });
});

describe('the day\'s market brief', () => {
  it('is written once, by the larger model', async () => {
    const y = 2047, { at, day } = inYear(y), a = asking();
    await listed(y, 'MOVES', 'STAYS');
    await reading('market', 'overall', 12, at(1)); await reading('sector:Energy', 'sector', -18, at(1)); await reading('MOVES', 'overall', 40, at(1)); await reading('MOVES', 'overall', 5, at(1, 0, 6)); await reading('STAYS', 'overall', 40, at(1)); await reading('STAYS', 'overall', 41, at(1, 0, 6));
    const macro = (id: string, over: Row): Row => ({ id: `${y}${id}`, series: id, period: `${y}-02`, value: null, unit: null, title: id, state: 'due', source: 'bls', url: 'https://www.bls.gov/x', at: `${y}-03-12`, fetched_at: at(1), ...over });
    await add('intel_macro', macro('withdrawn', { fetched_at: at(0) }), macro('US jobs', {}), macro('later', { at: `${y}-03-20` }), macro('US inflation', { state: 'out', value: '3.1', unit: 'percent in 12 months', at: at(1) }), macro('older', { series: 'US inflation', state: 'out', period: `${y}-01`, value: '2.9', unit: 'percent in 12 months', at: at(1) }));
    expect(await marketBrief(env, at(23, 20), a.deps, day)).toMatchObject({ items: 1, note: null });
    expect(await marketBrief(env, at(23, 40), a.deps, day)).toMatchObject({ items: 0, note: "the day's brief has been asked for" });
    expect([a.sheets.length, a.models[0]]).toEqual([1, 'claude-sonnet-5-6']);
    const says = a.sheets[0]!.items.map(i => i.says);
    expect(says).toEqual(expect.arrayContaining([expect.stringContaining('The whole market: overall reading is +12'), expect.stringContaining('Energy: sector sentiment is -18'), expect.stringContaining('MOVES: overall reading is +40'), `Due on 12 March ${y}: US jobs.`, `US inflation: +3.1% in 12 months, February ${y}.`]));
    expect(says.join()).not.toMatch(/STAYS|withdrawn|later|2\.9/);
    expect(await reports(`${y}-%`)).toMatchObject([{ id: `${day}-market`, subject: 'market', outcome: 'ok' }]);
  });
  it('that failed is a try that failed, three at most, also after midnight', async () => {
    const y = 2048, { at, day } = inYear(y), a = asking(), down: AnalystDeps = { ...a.deps, model: () => Promise.reject(new ModelFailure('overloaded')) };
    await reading('market', 'overall', 12, at(1));
    for (const time of [at(23, 20), at(23, 50), at(0, 20, 11)]) await expect(marketBrief(env, time, down, day)).rejects.toThrow(Failed);
    await expect(marketBrief(env, at(1, 20, 11), a.deps, day)).rejects.toThrow('each try failed');
    expect(a.sheets).toHaveLength(0);
    expect((await reports(`${y}-%`)).map(r => [r.id, r.outcome])).toEqual([[`${day}-market`, 'error'], [`${day}-market-2`, 'error'], [`${day}-market-3`, 'error']]);
  });
  it('is that of its evening after midnight as well, and the next evening has one of its own', async () => {
    const y = 2049, { at, day } = inYear(y), a = asking(), down: AnalystDeps = { ...a.deps, model: () => Promise.reject(new ModelFailure('overloaded')) };
    await reading('market', 'overall', 12, at(1));
    await expect(marketBrief(env, at(23, 50), down, day)).rejects.toThrow(Failed);
    expect(await marketBrief(env, at(0, 20, 11), a.deps, day)).toMatchObject({ items: 1 });
    expect(await marketBrief(env, at(23, 20, 11), a.deps, `${y}-03-11`)).toMatchObject({ items: 1 });
    expect((await reports(`${y}-%`)).map(r => [r.id, r.outcome])).toEqual([[`${day}-market`, 'error'], [`${day}-market-2`, 'ok'], [`${y}-03-11-market`, 'ok']]);
  });
  it('waits while there is no money, and an answer that was refused is not asked for again', async () => {
    const y = 2050, { at, day } = inYear(y), a = asking(), bad = asking(() => ({ summary: 'none' })), all = config.ai.INTEL_AI_DAILY_USD;
    await reading('market', 'overall', 12, at(1));
    expect(await engineLedger(db, day).setAside('intel:gone', 'm', all * 1_000_000, all * 1_000_000)).toBe('added');
    for (const minute of [30, 45]) await expect(marketBrief(env, at(23, minute), a.deps, day)).rejects.toThrow(Later);
    expect(a.sheets).toHaveLength(0);
    expect(await marketBrief(env, at(0, 5, 11), bad.deps, day)).toMatchObject({ items: 0, dropped: 1, note: 'no brief: the answer was refused' }); // a new day's money
    expect(await marketBrief(env, at(0, 20, 11), a.deps, day)).toMatchObject({ note: "the day's brief has been asked for" });
    expect((await reports(`${y}-%`)).map(r => [r.id, r.outcome])).toEqual([[`${day}-market`, 'rejected']]);
  });
});

// docs/reports/provider-terms.md: the model reads nothing of Finnhub and nothing of FRED, and no reading, finding or old report may carry it there.
describe('what the model may not read stays off, whatever carries it (INT-010)', () => {
  const NEVER = /GDP|retail sales|Results, 22|1[38] March|22 March/i;
  it('a day of FRED behind a reading of the economy, however many days stand before it', async () => {
    const y = 2051, { at, day } = inYear(y), a = asking();
    const days = Array.from({ length: 45 }, (_, k): Row => ({ id: `${y}d${String(k).padStart(2, '0')}`, series: `s${k}`, period: `${y}-03-12`, value: null, unit: null, title: `US jobs ${k}`, state: 'due', source: 'bls', url: 'https://www.bls.gov/x', at: `${y}-03-12`, fetched_at: at(1) }));
    await listed(y, 'RATES', 'CLEAN');
    await add('intel_macro', ...days, { ...days[0]!, id: `${y}fred`, series: 'gdp', title: 'US GDP and retail sales', source: 'fred', at: `${y}-03-18` });
    const on = (ids: string[]): Row => ({ level: 'high', evidence: JSON.stringify(ids.map(id => ({ kind: 'macro', id }))) }), all = days.map(d => d.id as string);
    for (const name of ['RATES', 'CLEAN', 'market']) await reading(name, 'overall', 30, at(1));
    await reading('RATES', 'macro', 60, at(1), { ...on([...all, `${y}fred`]), parts: '[{"label":"Growth","value":"US GDP and retail sales, 18 March"}]' });
    await reading('CLEAN', 'macro', 60, at(1), { ...on([`${y}d00`]), parts: '[{"label":"Jobs","value":"US jobs 0, 12 March"}]' });
    await reading('market', 'macro', 60, at(1), { ...on([`${y}fred`]), parts: '[{"label":"Growth","value":"US GDP, 18 March"}]' });
    await analystJob(env, at(2), a.deps); await marketBrief(env, at(23, 20), a.deps, day);
    const said = (name: string): string => JSON.stringify(a.sheets.find(s => s.subject === name)!.items);
    expect(a.sheets.map(s => s.subject).sort()).toEqual(['CLEAN', 'RATES', 'market']);
    expect(said('CLEAN')).toMatch(/Exposure to the economy is .*US jobs 0, 12 March/);
    for (const name of ['RATES', 'market']) { expect(said(name)).toContain('verall reading is +30'); expect(said(name)).not.toMatch(NEVER); expect(said(name)).not.toContain('xposure to the economy'); }
    expect(said('RATES')).toContain('Due on 12 March'); // a day that the model may read has a line of its own
  });
  it('a results day of Finnhub in a finding, and what a report said under an older version of the rules', async () => {
    const y = 2052, { at, day } = inYear(y), a = asking();
    await listed(y, 'FOUND'); await reading('FOUND', 'overall', 30, at(1)); await reading('market', 'overall', 10, at(1));
    const body = { changed: 'x', matters: 'It is new.', triggers: ['Outlook raised'], evidence: [], against: [], ahead: ['Results, 22 March'], risks: [], ends: 'The outlook is cut.' };
    await add('intel_findings', { id: `f${y}`, kind: 'opportunity', subject: 'FOUND', level: 'moderate', strength: 40, body: JSON.stringify(body), opened_at: at(1), changed_at: at(1) });
    const old = (id: string, subject: string, version: string, text: string, when: string): Row => ({ id, subject, sheet_hash: 'h', sheet_key: 'k', model: 'm', prompt_version: version, outcome: 'ok', body: JSON.stringify({ changed: [{ kind: 'fact', text, items: [] }] }), as_of: when, created_at: when });
    await add('intel_reports', old(`${y}a`, 'FOUND', VERSION, 'The outlook was raised.', at(0)), old(`${y}b`, 'FOUND', 'analyst-1', 'Results, 22 March, are due.', at(0, 30)), old(`${y}c`, 'market', 'analyst-1', 'Results, 22 March, are due.', at(0, 30)));
    await analystJob(env, at(2), a.deps); await marketBrief(env, at(23, 20), a.deps, day);
    expect(a.sheets.map(s => s.subject)).toEqual(['FOUND', 'market']);
    for (const sheet of a.sheets) { expect(JSON.stringify(sheet)).toContain('Outlook raised'); expect(JSON.stringify(sheet)).not.toMatch(NEVER); }
    expect(a.sheets[0]!.items.filter(i => i.is === 'said before').map(i => i.says)).toEqual(['The outlook was raised.']);
  });
});
