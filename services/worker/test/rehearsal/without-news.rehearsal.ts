// The practice evenings as they start (ADR-023, "Working without news"): stories arrive and none is from a source on the list, coins have no
// company figures, and nobody has connected a broker. A Sunday with the US market closed, a Monday with it open, and two evenings on which
// something really is wrong: no news on the Tuesday, no prices on the Wednesday. Then what must not be taken
// for one, a first try for prices that fails, and one that is easily missed, the coins' daily prices alone. Through the Worker's own doors, like ten-evenings.rehearsal.ts, on the same invented market.
import { env as bindings } from 'cloudflare:workers';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import trading from '../../../../config/trading.json';
import { AgentReport, Agents, News, Run, Today } from '@pentad/shared/schemas';
import wranglerText from '../../wrangler.jsonc?raw';
import { fakeModel, plainAnswer } from '../../src/agents/fake-model.ts';
import type { ManagerSheet } from '../../src/agents/manager.ts';
import type { Env } from '../../src/env.ts';
import { rulesHash, settingsOf } from '../../src/run/trial-settings.ts';
import { Sim, isDue } from './clock.ts';
import { COIN, SHARES, providers } from './world.ts';

const seams = vi.hoisted((): { sleep: ((ms: number) => Promise<void>) | null; answer: unknown } => ({ sleep: null, answer: null }));
vi.mock('../../src/providers/budget.ts', async original => ({ ...await original<object>(), realClock: { now: () => Date.now(), sleep: (ms: number) => seams.sleep!(ms) } }));
vi.mock('../../src/agents/deps.ts', () => ({ newsIsUsed: false, agentDeps: (env: Env) => ({ newsIsUsed: false, model: fakeModel(seams.answer as Parameters<typeof fakeModel>[0]), models: { research: env.AI_MODEL_RESEARCH, manager: env.AI_MODEL_MANAGER }, clock: { now: () => Date.now(), sleep: (ms: number) => seams.sleep!(ms) } }) }));
// The gate's script reads one file with Node: the rules that the Worker has too.
vi.mock('node:fs', () => ({ default: { readFileSync: () => JSON.stringify(trading) } }));
vi.resetModules(); // the Worker is loaded already, with the real ones
const { default: worker, DailyRun } = await import('../../src/index.ts');
const { saveUniverse } = await import('../../src/storage/universe.ts');
const { CHECKS } = await import('../../../../scripts/gate_data.mjs');
const { ask, makeEnv, serveKeys } = await import('../helpers.ts');
const { Watch } = await import('../news-watch.ts');

const DB = bindings.DB, CRONS = (JSON.parse(wranglerText.replace(/^\s*\/\/.*$/gm, '')) as { triggers: { crons: string[] } }).triggers.crons;
/** No evening goes near the news page's outlets (CMP-015). `outletsSeen`: what was found before the page itself was opened. */
const outlets = new Watch(bindings.RAW);
let outletsSeen: string[] = ['not looked yet'];
const env = makeEnv({ DATA_SOURCE: 'live', DB, RAW: outlets.RAW, AI_MODEL_RESEARCH: 'claude-haiku-5-5', AI_MODEL_MANAGER: 'claude-sonnet-5-6' });
/** What the gate takes these evenings for: this repository's own settings. */
const here = async (): Promise<{ rules: string; prompt: string }> => { const own = await settingsOf(env); return { rules: await rulesHash(own), prompt: own.prompt }; };
const sim = new Sim('2026-12-20T12:00:00Z'), asked: string[] = [];
/** On the Tuesday Alpaca's news does not answer, on the Wednesday its daily prices do not, on the Thursday they do from the second try on (a half day, so the
 *  first is at once), and on the closed Friday the coins' do not. */
const broken = (path: string): boolean => {
  const day = sim.now.slice(0, 10), coins = path.includes('/crypto/');
  if (path.endsWith('/news')) return day === '2026-12-22';
  return path.endsWith('/bars') && ((day === '2026-12-23' && sim.now >= '2026-12-23T12:00') || (day === '2026-12-24' && !coins && sim.now >= '2026-12-24T12:00' && sim.now < '2026-12-24T21:18') || (day === '2026-12-25' && coins));
};

/** NOVA alone has told the SEC its figures. PART's price rises as well, and nothing else is known of it. */
const answers = (): ((r: Request) => Promise<Response>) => {
  const usual = providers(() => sim.ms, () => false);
  return async r => {
    const url = new URL(r.url);
    if (broken(url.pathname)) return new Response('', { status: 503 });
    const res = await usual(r);
    if (url.pathname.endsWith('/news')) return Response.json(JSON.parse((await res.text()).replaceAll('"benzinga"', '"Example Wire"')));
    if (url.pathname.includes('/submissions/CIK0000000001')) {
      const { filings: { recent } } = await res.json<{ filings: { recent: Record<string, string[]> } }>(), quarter: Record<string, string> = { accessionNumber: '0000000001-26-000010', filingDate: '2026-10-30', reportDate: '2026-09-30', acceptanceDateTime: '2026-10-30T20:05:00.000Z', form: '10-Q', primaryDocument: 'q.htm', items: '', primaryDocDescription: '10-Q' };
      return Response.json({ filings: { recent: Object.fromEntries(Object.entries(recent).map(([k, v]) => [k, [...v, quarter[k]]])) } });
    }
    if (url.pathname.includes('/CIK0000000001/us-gaap/Revenues')) return Response.json({ cik: 1, taxonomy: 'us-gaap', tag: 'Revenues', label: 'Revenues', units: { USD: [{ start: '2026-07-01', end: '2026-09-30', val: 4_800_000_000, accn: '0000000001-26-000010', fy: 2026, fp: 'Q3', form: '10-Q', filed: '2026-10-30' }, { start: '2025-07-01', end: '2025-09-30', val: 4_000_000_000, accn: '0000000001-26-000010', fy: 2026, fp: 'Q3', form: '10-Q', filed: '2026-10-30' }] } });
    return res;
  };
};
/** A manager who would buy whatever is put before it. What may be bought is not for it to say. */
seams.answer = ((sheet, r) => {
  asked.push(sheet.symbol); outlets.reads(JSON.stringify(sheet));
  const said = plainAnswer(sheet, r) as Record<string, unknown>;
  if ('score' in said) return { ...said, score: 8 };
  if (!('decisions' in said)) return said;
  return { decisions: (sheet as unknown as ManagerSheet).names.map(({ symbol, checks }) => ({ symbol, action: 'buy', weight_pct: 4, checks: checks.filter(c => c.signal === '+').map(c => c.check.toLowerCase()), reason: 'two_agree' })) };
}) satisfies Parameters<typeof fakeModel>[0];

const read = async <T>(path: string, shape: { parse: (x: unknown) => T }): Promise<T> => shape.parse(await (await ask(path, { env, app: worker })).json());
const all = async <T>(sql: string, ...values: unknown[]): Promise<T[]> => (await DB.prepare(sql).bind(...values).all<T>()).results;

interface Evening { status: string; note: string; asked: string[]; agree: Record<string, number>; mayBuy: string[]; whyNot: Record<string, string | null>; proposed: string[]; told: string[]; run: NonNullable<Run['run']>; today: Today; nova: AgentReport; practice: string; phase4: string; gate: string }
const evenings: Record<string, Evening> = {};
let agents: Agents, news: News;
/** How the evening ended, and what the Owner can read of it. */
async function look(day: string): Promise<Evening> {
  const id = (await all<{ id: string }>('SELECT id FROM runs WHERE london_date = ?', day))[0]!.id, file = async (name: string): Promise<string> => await (await env.RAW.get(`reports/${name}/${day}.md`))!.text();
  const names = await all<{ symbol: string; agree: number; eligible: number; why: string | null }>('SELECT symbol, agree, eligible, ineligible_reason AS why FROM candidates WHERE run_id = ?', id), [end] = await all<{ status: string; note: string }>('SELECT status, note FROM v_run_status WHERE run_id = ?', id);
  const { problems, said } = await CHECKS['dry-runs'](sql => all(sql), { GATE_CLEAN_DRY_RUNS: Object.keys(evenings).length + 1, GATE_RULE_BREACHES_MAX: 0 }, sim.ms, await here());
  return {
    ...end!, asked: [...asked], agree: Object.fromEntries(names.map(n => [n.symbol, n.agree])), mayBuy: names.filter(n => n.eligible).map(n => n.symbol), whyNot: Object.fromEntries(names.map(n => [n.symbol, n.why])),
    proposed: (await all<{ p: string }>("SELECT symbol || ' ' || side || ' ' || mode || ' ' || initial_status AS p FROM proposals WHERE run_id = ?", id)).map(x => x.p),
    told: (await all<{ t: string }>("SELECT title || ': ' || body AS t FROM notifications WHERE link = ? ORDER BY rowid", `/runs/${id}`)).map(x => x.t),
    run: (await read('/api/runs/latest', Run)).run!, today: await read('/api/today', Today), nova: await read('/api/research/NOVA', AgentReport), practice: await file('practice'), phase4: await file('phase-4'), gate: problems.join('; ') || said,
  };
}
const DAYS = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'] as const, [SUNDAY, MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = DAYS;

beforeAll(async () => {
  await Watch.plant(bindings.RAW, '2026-12-20T20:40:00.000Z');
  serveKeys();
  const keysOnly = vi.mocked(globalThis.fetch).getMockImplementation()!, provider = answers();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => { const url = String(input instanceof Request ? input.url : input); outlets.asks(url); return url.includes('cloudflareaccess.com') ? keysOnly(input, init) : provider(new Request(input, init)); });
  seams.sleep = ms => sim.pass(ms);
  env.DAILY_RUN = sim.workflow<{ londonDate: string }>((event, step) => (Object.defineProperty(Object.create(DailyRun.prototype) as InstanceType<typeof DailyRun>, 'env', { value: env })).run(event, step), () => undefined);
  await saveUniverse(DB, SUNDAY, [...SHARES, COIN].map((symbol, k): Parameters<typeof saveUniverse>[2][number] => {
    const coin = symbol === COIN;
    return { symbol, name: `${symbol.replace('/', ' ')} Example`, group: coin ? 'crypto' : 'us', sector: coin ? 'Coins' : 'Technology', country: 'US', exchange: coin ? 'CRYPTO' : 'NASDAQ', marketCapUsd: 1_000_000_000 - k, rank: coin ? 1 : k + 1, qtyStep: coin ? '0.0001' : '0.001', priceStep: coin ? '0.01' : null, nameSource: 'finnhub' };
  }), sim.now);
  sim.onMinute = async ms => { for (const cron of CRONS) if (isDue(cron, ms)) await worker.scheduled({ cron, scheduledTime: ms, noRetry: () => undefined }, env); };
  for (const day of DAYS) {
    asked.length = 0;
    // A story whose time nobody can read, about a name that nothing else is wrong with. No provider's answer is stored like that; a fault of ours could be.
    if (day === MONDAY) await DB.batch([
      DB.prepare("INSERT INTO news_items (id, provider, provider_id, kind, headline, source, url, published_at, headline_key, fetched_at) VALUES ('odd', 'alpaca', 'odd', 'news', 'PART example story', 'Example Wire', 'https://news.example/odd', '2026-12-21 at noon', 'odd', '2026-12-21T12:00:00.000Z')"),
      DB.prepare("INSERT INTO news_symbols (news_id, symbol) VALUES ('odd', 'PART')"),
    ]);
    await sim.until(Date.parse(`${day}T23:30:00Z`));
    evenings[day] = await look(day);
  }
  outletsSeen = await outlets.found(DB);
  [agents, news] = [await read('/api/agents', Agents), await read('/api/news', News)];
}, 300_000);
afterAll(() => { vi.useRealTimers(); });

const NOT_USED = "News isn't used: no source on your list";
const sentiment = (e: Evening): string | undefined => e.run.timeline.find(t => t.agent === 'sentiment')?.note;
const missingOn = (e: Evening, day: string): string => e.practice.split('## What was missing')[1]!.split(`**${day}**`)[1]!.split('**')[0]!;

test('the market open and every story from a stranger: a whole evening, and a share with two good checks is proposed', () => {
  const e = evenings[MONDAY]!;
  expect([e.status, e.run.status, e.run.missing.filter(m => !m.startsWith('A safety message'))]).toEqual(['complete', 'complete', []]);
  expect(e.proposed).toEqual(['NOVA buy dry awaiting_approval']);
  expect([e.nova.fundamentals.verdict.state, e.nova.sentiment.verdict.label, e.nova.technicals.verdict.state]).toEqual(['positive', 'Not used', 'positive']);
});
test('nothing is proposed on one good check, neither a share without figures nor the coin, though the manager would buy anything', () => {
  const { agree, mayBuy } = evenings[MONDAY]!;
  expect(mayBuy).toEqual(['NOVA']);
  expect([agree.NOVA, agree.PART, agree[COIN]]).toEqual([2, 1, 1]);
});
test('no story is put before a model, and the stories are still there to read', () => {
  expect(evenings[MONDAY]!.asked).toEqual(['NOVA', undefined]); // Fundamentals about the one with figures, then the manager
  expect(news.edition!.latest.length + news.edition!.top.length).toBeGreaterThan(0);
});
test('six practice evenings, every minute of them, ask no outlet and read, store and tell a model nothing of what one said (CMP-015)', () => { expect(outletsSeen).toEqual([]); });
test('the market closed: a whole evening on the coin alone, which cannot be bought', () => {
  const e = evenings[SUNDAY]!;
  expect([e.status, e.run.coins_only, e.run.no_trade, e.proposed, e.agree[COIN], e.asked]).toEqual(['complete', true, 'No name passed two checks.', [], 1, []]);
  expect(e.phase4).not.toMatch(/\| fundamentals \| 0 \| 0 \| [1-9]/); // shares nobody asked about are no failed calls
});
test('a feed that is broken on such an evening is still a fault, and is told; nothing new is bought, although no story is a check', () => {
  const e = evenings[TUESDAY]!;
  expect([e.status, e.today.run?.status, e.proposed]).toEqual(['degraded', 'degraded', []]);
  expect(e.run.missing).toContain('News could not be collected for some names.');
  expect(e.told.join()).toMatch(/^Daily run incomplete: .*Not whole: news\./);
  expect(missingOn(e, TUESDAY)).toContain('news: the news was not whole');
});
test('prices that do not come: two good checks are not enough, because the price is not of today', () => {
  const e = evenings[WEDNESDAY]!;
  expect([e.status, e.agree.NOVA, e.whyNot.NOVA, e.whyNot[COIN], e.mayBuy, e.proposed]).toEqual(['degraded', 2, 'No fresh price', 'No fresh price', [], []]);
  expect(e.run.missing).toContain('Some prices could not be collected.');
  expect(e.told.join()).toMatch(/^Daily run incomplete: .*Not whole: prices,/);
});
const technicals = (e: Evening): string | undefined => e.run.timeline.find(t => t.agent === 'technicals')?.note;
test('a first try that fails and a second that gets every price: a whole evening, and the report says so as a fact', () => {
  const e = evenings[THURSDAY]!;
  expect([e.status, e.run.missing.filter(m => !m.startsWith('A safety message')), e.proposed, technicals(e)]).toEqual(['complete', [], ['NOVA buy dry awaiting_approval'], 'Price trends checked']);
  expect(e.told.join()).toMatch(/^Daily run finished: (?!.*Not whole)/);
  expect(missingOn(e, THURSDAY)).toContain('- The first try for prices failed, the second got them all.');
  expect(missingOn(e, THURSDAY)).not.toContain('prices 1');
});
test("only the coins' prices do not come: a fault, by name, and no word of new prices", () => {
  const e = evenings[FRIDAY]!;
  expect([e.status, e.whyNot[COIN], technicals(e)]).toEqual(['degraded', 'No fresh price', 'Price trends checked, not all on new prices']);
  expect(e.run.missing).toContain('Some prices could not be collected.');
  expect(missingOn(e, FRIDAY)).toContain(`price check: no price of the day: ${COIN}`);
  expect([MONDAY, TUESDAY, WEDNESDAY].map(d => technicals(evenings[d]!))).toEqual(['Price trends checked', 'Price trends checked', 'Price trends checked, not all on new prices']);
});
test('that news is not used is said calmly, on the Daily run, on Agents and in the report, and in no notice', () => {
  expect(DAYS.map(d => sentiment(evenings[d]!))).toEqual(DAYS.map(() => NOT_USED));
  expect(agents.news_on).toBe(!trading.news.WITHOUT_NEWS);
  const e = evenings[FRIDAY]!, once = 'The Owner decided to work without news for now: it was no check on any of these 6 evenings.';
  for (const text of [e.practice, e.phase4]) {
    expect(text.split(once)).toHaveLength(2);
    expect(text).not.toMatch(/ALMOST ALL|Example Wire|no data: Fundamentals/);
  }
  for (const d of DAYS) expect(missingOn(e, d).split(NOT_USED)).toHaveLength(2);
  expect(e.phase4).toContain('No name had good news that counted on these evenings, so there is nothing to compare.');
  expect(e.phase4).toContain('- Evenings before this one: 5. Complete 3, incomplete 2, failed 0.');
  expect(Object.values(evenings).flatMap(x => x.told).join()).not.toContain('source');
});
test('the gate of Phase 4 counts all six as evenings, the closed ones and those with a fault among them', () => {
  expect(evenings[FRIDAY]!.gate).toBe('6 evenings in a row have published; 2 of them proposed something, 2 proposals in all, and none breaks a rule');
});
