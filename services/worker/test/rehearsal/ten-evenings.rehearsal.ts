// The dress rehearsal (docs/50-phases.md, Phase 4): two practice evenings and then ten with the pretend broker, through the Worker's own
// doors: the crons of wrangler.jsonc, the Workflows, the minute's round and the Owner's routes, on one clock and invented data.
// It takes about ten minutes, so the usual suite plays only the two practice evenings: a rule that lets the invented world propose nothing
// is seen in the pull request that brings it. All of it is `pnpm run gate:rehearsal`, which the gate of Phase 4 runs. Every name, price and
// story is invented, so what it prints may be public.
import { env as bindings } from 'cloudflare:workers';
import { afterAll, beforeAll, expect, inject, test, vi } from 'vitest';
import { formatDecimal, parseDecimal as d } from '@pentad/core/decimal';
import { ApproveResult, ConfirmResult } from '@pentad/shared/schemas/changes';
import { Agents, Allocation, Portfolio, ProfitLoss, Proposals, Run, Scorecard, Switched, Today } from '@pentad/shared/schemas';
import { tradingRules } from '@pentad/core/rules';
import wranglerText from '../../wrangler.jsonc?raw';
import trading from '../../../../config/trading.json';
import { fakeModel, plainAnswer } from '../../src/agents/fake-model.ts';
import type { ManagerSheet } from '../../src/agents/manager.ts';
import { BrokerError, type Broker } from '../../src/broker/broker.ts';
import { FakeBroker } from '../../src/broker/fake.ts';
import { sessionOn } from '../../src/broker/hours.ts';
import type { Desk } from '../../src/broker/state.ts';
import type { Env } from '../../src/env.ts';
import { startSegment } from '../../src/pipeline/line.ts';
import type { Weekly } from '../../src/pipeline/weekly.ts';
import { rulesHash, settingsOf } from '../../src/run/trial-settings.ts';
import { withoutCause } from '../causes.ts';
import { ownPhone } from '../passkeys.ts';
import { Sim, isDue } from './clock.ts';
import { COIN, DIVIDEND, SHARES, SPLIT, addDay, isSession, lastSession, market, providers } from './world.ts';

const seams = vi.hoisted((): { desk: unknown; sleep: ((ms: number) => Promise<void>) | null; answer: unknown } => ({ desk: null, sleep: null, answer: null }));
vi.mock('../../src/broker/desk.ts', () => ({ deskFor: () => seams.desk }));
vi.mock('../../src/providers/budget.ts', async original => ({ ...await original<object>(), realClock: { now: () => Date.now(), sleep: (ms: number) => seams.sleep!(ms) } }));
vi.mock('../../src/agents/deps.ts', () => ({ newsIsUsed: true, agentDeps: (env: Env) => ({ newsIsUsed: true, model: fakeModel(seams.answer as Parameters<typeof fakeModel>[0]), models: { research: env.AI_MODEL_RESEARCH, manager: env.AI_MODEL_MANAGER }, clock: { now: () => Date.now(), sleep: (ms: number) => seams.sleep!(ms) } }) }));
// These evenings are of the day a source of news is on the list, and their stories are invented. None is there now (test/agents/live-wire.test.ts).
vi.mock('../../src/agents/sources.ts', async original => { const real = await original<typeof import('../../src/agents/sources.ts')>(); return { ...real, mayGoToTheModel: (data: Env['DATA_SOURCE']) => new Set([...real.mayGoToTheModel(data), 'news:alpaca']) }; });
// The gate's script reads one file with Node: the rules that the Worker has too.
vi.mock('node:fs', () => ({ default: { readFileSync: () => JSON.stringify(trading) } }));
vi.resetModules(); // the Worker is loaded already, with the real ones
const { default: worker, DailyRun, ExportDatabase } = await import('../../src/index.ts');
const { ListedSplits } = await import('../../src/providers/splits.ts');
const { FilingLook } = await import('../../src/run/filing-look.ts');
const { LatestPrices } = await import('../../src/providers/latest.ts');
const { ProviderClient } = await import('../../src/providers/client.ts');
const { onD1, onR2, verifyJournal } = await import('../../src/storage/manifest.ts');
const { saveUniverse } = await import('../../src/storage/universe.ts');
const { CHECKS } = await import('../../../../scripts/gate_data.mjs');
const { ask, makeEnv, serveKeys } = await import('../helpers.ts');
const { Watch } = await import('../news-watch.ts');

declare module 'vitest' { interface ProvidedContext { rehearsal?: 'whole' } }
const WHOLE = inject('rehearsal') === 'whole';

const DB = bindings.DB, ORIGIN = 'https://pentad-preview.example.workers.dev';
const CRONS = (JSON.parse(wranglerText.replace(/^\s*\/\/.*$/gm, '')) as { triggers: { crons: string[] } }).triggers.crons;
const all = async <T = Record<string, unknown>>(sql: string, ...values: unknown[]): Promise<T[]> => (await DB.prepare(sql).bind(...values).all<T>()).results;
const one = async <T>(sql: string, ...values: unknown[]): Promise<T | null> => (await all<T>(sql, ...values))[0] ?? null;

const sim = new Sim('2026-12-20T12:00:00Z');
/** Everything that is not as it should be, with its moment. The rehearsal goes on, so that one fault does not hide the next. */
const faults: string[] = [];
const fault = (what: string): void => { const line = `${sim.now.slice(0, 16)} ${what}`; if (!faults.some(f => f.slice(17) === what)) { faults.push(line); console.log(`FAULT ${line.slice(0, 400)}`); } };
const logged: string[] = [], story: string[] = [];
const tell = (what: string): void => { story.push(`${sim.now.slice(0, 16)} ${what}`); console.log(story.at(-1)!.slice(0, 200)); };

let me = '', down = false, late = false;
const books = new FakeBroker(market('rehearsal'), () => sim.now);
/** The broker as the app reaches it: silent while Alpaca is down. */
const broker = new Proxy(books, { get: (target, name) => { const member: unknown = Reflect.get(target, name, target); return typeof member !== 'function' ? member : (...given: unknown[]): unknown => (down ? Promise.reject(new BrokerError('no_answer', 'no answer')) : Reflect.apply(member, target, given)); } }) as Broker;

/** R2 with the lock that production has on the journal's files (ADR-010): one that is there is neither written over nor taken away. */
const locked = (key: string): void => { if (key.startsWith('journal/')) throw new Error('The object is locked by the bucket policy. (10069)'); };
/** And no evening goes near what the news page fetches for itself (CMP-015). */
const newsPage = new Watch(bindings.RAW);
const RAW = new Proxy(newsPage.RAW, { get(target, name) {
  if (name === 'put') return async (...a: Parameters<R2Bucket['put']>) => { if (a[0].startsWith('journal/') && await target.head(a[0])) locked(a[0]); return target.put(...a); };
  if (name === 'delete') return async (key: string) => { if (await target.head(key)) locked(key); return target.delete(key); };
  const member: unknown = Reflect.get(target, name); return typeof member === 'function' ? member.bind(target) as unknown : member;
} });
const env: Env = makeEnv({ DATA_SOURCE: 'live', DB, RAW, AI_MODEL_RESEARCH: 'claude-haiku-5-5', AI_MODEL_MANAGER: 'claude-sonnet-5-6' });
/** What the gate takes these evenings for: this repository's own settings. */
const here = async (): Promise<{ rules: string; prompt: string }> => { const own = await settingsOf(env); return { rules: await rulesHash(own), prompt: own.prompt }; };
const ended: Record<string, unknown> = {};
/** Cloudflare alone can construct a Workflow; its own methods need nothing of that but the settings. */
const of = <T extends object>(workflow: { prototype: T }): T => Object.defineProperty(Object.create(workflow.prototype) as T, 'env', { value: env });
const patient = (): InstanceType<typeof ProviderClient> => new ProviderClient(env, { patienceMs: 20_000 });
const connect = (): void => {
  env.BROKER = 'alpaca';
  seams.desk = {
    db: DB, broker, brokerName: 'fake', rules: tradingRules(trading), tradingMode: 'paper', runTimeLondon: trading.run.RUN_TIME_LONDON, now: () => new Date().toISOString(),
    splits: new ListedSplits(patient), filings: new FilingLook(env, patient), sessions: { on: day => sessionOn(patient(), day) }, prices: new LatestPrices(patient),
  } satisfies Desk;
};

/** What the manager says each evening. Everything else that is held is held on. */
const PLAN: Record<string, { buy?: string[]; sell?: string[] }> = {
  '2026-12-20': { buy: [COIN] }, '2026-12-21': { buy: ['NOVA', 'PART'] }, // practice
  '2026-12-22': { buy: ['NOVA'] }, // the first evening with the broker
  '2026-12-23': { buy: ['NOVA', 'PART', COIN] }, '2026-12-24': { buy: ['SPLT', 'DIVI', 'LEFT'] }, '2026-12-29': { buy: ['FALL'] }, '2026-12-30': { sell: ['NOVA'] }, '2026-12-31': { sell: ['NOVA'] },
};
seams.answer = ((sheet, r) => {
  newsPage.reads(JSON.stringify(sheet));
  const said = plainAnswer(sheet, r) as Record<string, unknown>, plan = PLAN[new Date(sim.ms).toISOString().slice(0, 10)] ?? {};
  // A name is sold for bad news alone: a reason that is not true of its checks would drop the decision (ADR-021).
  if ('labels' in said) return { ...said, labels: (said.labels as { id: string }[]).map(l => ({ ...l, label: plan.sell?.includes(sheet.symbol) ? 'bearish' : 'bullish' })) };
  if (!('decisions' in said)) return said;
  return { decisions: (sheet as unknown as ManagerSheet).names.map(({ symbol, checks }) => {
    const plus = checks.filter(c => c.signal === '+').map(c => c.check.toLowerCase());
    if (plan.buy?.includes(symbol)) return { symbol, action: 'buy', weight_pct: 4, checks: plus, reason: plus.length === 3 ? 'all_agree' : 'two_agree' };
    if (plan.sell?.includes(symbol)) return { symbol, action: 'sell', checks: ['sentiment'], reason: 'bad_news' };
    return { symbol, action: 'hold', checks: ['technicals'], reason: 'no_trade' };
  }) };
}) satisfies Parameters<typeof fakeModel>[0];

// ---------- the Owner ----------
let keys = 0;
const post = (path: string, body: unknown = {}): Promise<Response> => ask(path, { method: 'POST', env, app: worker, origin: ORIGIN, headers: { origin: ORIGIN, 'idempotency-key': `rehearsal-${++keys}`.padEnd(20, 'x') }, body: JSON.stringify(body) });
const read = async <T>(path: string, shape: { parse: (x: unknown) => T }): Promise<T> => { const res = await ask(path, { env, app: worker, origin: ORIGIN }); const body: unknown = await res.json(); try { return shape.parse(body); } catch { throw new Error(`${path} answered ${res.status} ${JSON.stringify(body).slice(0, 300)}`); } };
const waiting = async (symbol: string): Promise<Proposals['waiting'][number] | undefined> => (await read('/api/proposals', Proposals)).waiting.find(p => p.symbol === symbol);
const approve = async (symbol: string): Promise<Proposals['waiting'][number] | null> => {
  const p = await waiting(symbol);
  if (!p) { fault(`${symbol} is not on the Proposals screen`); return null; }
  const res = await post(`/api/proposals/${encodeURIComponent(p.id)}/approve`), body: unknown = await res.json(), got = ApproveResult.safeParse(body);
  if (!got.success || !got.data.approved) fault(`${symbol} could not be approved: ${JSON.stringify(body).slice(0, 400)}`);
  return p;
};
const confirm = async (p: Proposals['waiting'][number]): Promise<{ status: number; outcome: string }> => {
  const terms = { qty: p.qty, limit_price: p.limit_price, stop_price: p.stop_loss, max_cost_cents: p.max_cost_cents }, path = `/api/proposals/${encodeURIComponent(p.id)}`;
  const asked = await post(`${path}/challenge`, terms), phone = await ownPhone(DB, env.RAW, me, ORIGIN);
  const res = await post(`${path}/confirm`, asked.ok ? { ...terms, proof: await phone.sign((await asked.clone().json<{ challenge: string }>()).challenge) } : terms), body = await res.json<Record<string, unknown>>(), got = ConfirmResult.safeParse(body);
  return { status: res.status, outcome: got.success ? got.data.outcome : (body.error as { code: string } | undefined)?.code ?? JSON.stringify(body) };
};
const take = async (symbol: string, outcome = 'sent'): Promise<void> => {
  const p = await approve(symbol);
  if (!p) return;
  const got = await confirm(p);
  tell(`Owner: ${p.side} ${symbol} ${p.qty}: ${got.outcome}`);
  if (got.outcome !== outcome) fault(`${symbol}: confirm said ${got.outcome} (${got.status}), not ${outcome}`);
};

const member = (symbol: string, rank: number): Parameters<typeof saveUniverse>[2][number] => ({ symbol, name: `${symbol.replace('/', ' ')} Example`, group: symbol === COIN ? 'crypto' : 'us', sector: symbol === COIN ? 'Coins' : 'Technology', country: 'US', exchange: symbol === COIN ? 'CRYPTO' : 'NASDAQ', marketCapUsd: 1_000_000_000 - rank, rank, qtyStep: symbol === COIN ? '0.0001' : '0.001', priceStep: symbol === COIN ? '0.01' : null, nameSource: 'alpaca' });
const listOf = (...without: string[]): ReturnType<typeof member>[] => [...SHARES.filter(s => !without.includes(s)).map((s, k) => member(s, k + 1)), member(COIN, 1)];

const isStopped = async (): Promise<boolean> => (await one("SELECT 1 FROM v_switch_state WHERE account_id = ? AND state = 'on'", me)) !== null;
/** Trading resumes only on the Owner's own word, signed with the phone. */
const resume = async (): Promise<void> => {
  if (!await isStopped()) { fault('there is nothing to resume: trading is not stopped'); return; }
  const { switch: now } = await read('/api/agents', Agents) as unknown as { switch: { event: string | null } };
  const ends = now.event ?? '', asked = await post('/api/switch/challenge', { ends }), phone = await ownPhone(DB, env.RAW, me, ORIGIN);
  const res = await post('/api/switch', { state: 'off', ends, proof: asked.ok ? await phone.sign((await asked.json<{ challenge: string }>()).challenge) : null }), body: unknown = await res.json(), got = Switched.safeParse(body);
  if (!got.success || got.data.switch.on) fault(`Resume did not resume: ${JSON.stringify(body).slice(0, 300)}`);
};
/** The gate of Phase 4 itself, asked of this database: how many evenings in a row does it count? */
const gate = async (evenings: number, at: string): Promise<string> => { const { problems, said } = await CHECKS['dry-runs'](sql => all(sql), { GATE_CLEAN_DRY_RUNS: evenings, GATE_RULE_BREACHES_MAX: 0 }, Date.parse(at), await here()); return problems.join('; ') || said; };

let lapsed: Proposals['waiting'][number] | null = null;
/** What happens, and when. The Owner's taps go through his routes. */
const SCRIPT: [at: string, what: string, act: () => Promise<void> | void][] = [
  ['2026-12-22T12:00', 'Alpaca is connected', async () => { connect(); await ownPhone(DB, env.RAW, me, ORIGIN); /* the passkey was made before */ }],
  ['2026-12-22T21:45', 'on the first evening there is no close to measure a loss from, so nothing can be bought', async () => { if (await waiting('NOVA')) fault('NOVA can be bought without a close to measure the day\'s loss from'); }],
  ['2026-12-23T12:00', 'the paper trial begins at today\'s close', async () => {
    await startSegment(DB, { accountId: me, startedOn: '2026-12-23', startingCashCents: 10_000_000n, members: [...SHARES, COIN], baseline: await (await import('../../src/run/trial-settings.ts')).settingsOf(env), reason: 'the paper trial' });
  }],
  ['2026-12-23T21:45', 'NOVA and PART are bought; the coin is approved', async () => {
    books.fillAtMost(`pentad-${(await waiting('PART'))?.id ?? '?'}-entry`, d('30'));
    await take('NOVA'); await take('PART');
    lapsed = await approve(COIN);
  }],
  ['2026-12-23T21:57', 'the coin is confirmed twelve minutes after its approval', async () => {
    if (!lapsed) return;
    const got = await confirm(lapsed);
    if (got.outcome !== 'approval_lapsed') fault(`an approval of twelve minutes ago: ${got.outcome} (${got.status})`);
    await take(COIN);
  }],
  ['2026-12-24T21:50', 'three more, for Monday', async () => { for (const s of ['SPLT', 'DIVI', 'LEFT']) await take(s); }],
  ['2026-12-27T21:14', 'tonight Cloudflare is late with the evening\'s cron', () => { late = true; }],
  ['2026-12-27T21:48', 'and there it is', async () => { late = false; await fire('15 21 * * *', Date.parse('2026-12-27T21:15:00Z')); }],
  ['2026-12-28T18:00', 'LEFT leaves the list while it is held', async () => { await saveUniverse(DB, '2026-12-28', listOf('LEFT'), sim.now); }],
  ['2026-12-28T21:10', 'Alpaca is down, the broker and the prices', () => { down = true; }],
  ['2026-12-28T22:40', 'Alpaca answers again', () => { down = false; }],
  ['2026-12-29T12:00', 'the outage stopped trading, and the Owner resumes it', () => resume()],
  ['2026-12-29T21:50', 'FALL is bought', async () => { await take('FALL'); }],
  [`${SPLIT.exDate}T09:00`, 'the shares of SPLT are twice as many', () => {
    const qty = heldNow(SPLIT.symbol);
    if (qty) books.outside({ kind: 'split', symbol: SPLIT.symbol, side: null, qty, price: null, amountCents: null }, true, SPLIT.exDate);
  }],
  ['2026-12-30T21:50', 'NOVA is to be sold at the next opening', async () => { await take('NOVA', 'waiting'); }],
  ['2026-12-30T22:30', 'the Owner stops all trading', async () => {
    const got = Switched.parse(await (await post('/api/switch', { state: 'on' })).json());
    if (!got.done || !got.switch.on) fault('Stop did not stop');
  }],
  ['2026-12-31T09:00', 'and resumes it in the morning', () => resume()],
  [`${DIVIDEND.paid}T15:00`, 'the dividend of DIVI is paid', () => {
    const cents = (heldNow(DIVIDEND.symbol) * BigInt(DIVIDEND.perShare * 100)) / 1_000_000_000n;
    if (cents) books.outside({ kind: 'dividend', symbol: DIVIDEND.symbol, side: null, qty: null, price: null, amountCents: cents }, true, DIVIDEND.paid);
  }],
  ['2026-12-31T21:50', 'NOVA is to be sold after New Year', async () => { await take('NOVA', 'waiting'); }],
];

/**
 * What has to become of every order but the stops that only rested. The three of Christmas Eve wait through a closed Friday and a weekend.
 * FALL by hand: 4% of what the account is worth on the evening of the 29th, at the limit of $60.24 + 0.35% = $60.45. Since they were bought NOVA
 * has gained 9.652 x $1.00, PART 30 x $0.15, the coin 21.561 x $0.54, SPLT 19.9 x $0.10, DIVI 39.801 x $0.05 and LEFT 49.752 x $0.04: $31.77 in all,
 * so 4% of $100,031.77 is $4,001.27, which buys 66.191. Without the three of Christmas Eve, which were once cancelled, it was 66.187.
 */
const BECAME = [
  '2026-12-23 entry NOVA: filled 9.652 of 9.652', '2026-12-23 entry PART: cancelled 30 of 79.617', '2026-12-23 entry COIN/USD: filled 21.561 of 21.561', '2026-12-23 stop COIN/USD: filled 21.561 of 21.561',
  '2026-12-24 entry SPLT: filled 19.9 of 19.9', '2026-12-24 entry DIVI: filled 39.801 of 39.801', '2026-12-24 entry LEFT: filled 49.752 of 49.752',
  '2026-12-29 entry FALL: filled 66.191 of 66.191', '2026-12-30 stop FALL: filled 66.191 of 66.191', '2026-12-30 exit NOVA: cancelled 0 of 9.652', '2026-12-31 exit NOVA: filled 9.652 of 9.652',
];

// ---------- the pretend broker's own books, read past every fault ----------
let positions: { symbol: string; qty: bigint }[] = [], resting: { symbol: string; side: string; qty: bigint; filledQty: bigint; stopPrice: bigint | null; type: string }[] = [];
const heldNow = (symbol: string): bigint => positions.find(p => p.symbol === symbol)?.qty ?? 0n;
const inSession = (ms: number): boolean => { const day = new Date(ms).toISOString().slice(0, 10), hm = new Date(ms).toISOString().slice(11, 16); return isSession(day) && hm >= '14:30' && hm < (day === '2026-12-24' ? '18:00' : '21:00'); };
const bareSince = new Map<string, number>();

/** After every minute: whatever is held has a stop at the broker for all of it, or has not been without one for longer than it may. */
async function everyMinuteCheck(ms: number): Promise<void> {
  if (!seams.desk) return;
  [positions, resting] = [await books.positions(), (await books.openOrders())];
  for (const p of positions) {
    const covered = resting.filter(o => o.symbol === p.symbol && o.side === 'sell').reduce((sum, o) => sum + o.qty - o.filledQty, 0n) >= p.qty;
    // A share trades in its sessions alone, so only minutes in one count; nothing can be placed while Alpaca is down.
    if (covered || (p.symbol !== COIN && !inSession(ms)) || down) { bareSince.delete(p.symbol); continue; }
    const since = bareSince.get(p.symbol) ?? ms;
    bareSince.set(p.symbol, since);
    if (ms - since > 10 * 60_000 && !await isStopped()) fault(`${p.symbol} has been without a stop for more than ten minutes, and trading goes on`);
  }
}

/** How an evening may end when it does not end whole, and whether it has published then. Any other has to be complete and to have published. */
const ENDS: Record<string, { status: string; published: boolean }> = {
  '2026-12-22': { status: 'degraded', published: true }, // the first with a broker: no close yet to measure a loss from
  '2026-12-28': { status: 'degraded', published: false }, // Alpaca is down
};
/** What the Worker may write down as an error, and when: that Alpaca does not answer, while it does not. Any other is a fault, or a swallowed one would not show. */
const DOWN = ['2026-12-28T21:10', '2026-12-28T22:40'] as const;
const ALLOWED = [/^\{"at":"watch","order":"[^"]+","error":"BrokerError"\}$/, /^\{"at":"reconcile","error":"BrokerError"\}$/, /^\{"at":"run","run":"daily-[^"]+","step":"(?:positions|candidates|manager)","error":"BrokerError"\}$/, /^\{"at":"run","run":"daily-[^"]+","step":"(?:calendar|publish)","error":"Error"\}$/];
const strange: string[] = [];
let looked = 0;
function logCheck(): void {
  for (const line of logged.slice(looked)) {
    const at = line.slice(0, 16), what = line.slice(line.indexOf(' ') + 1);
    if (!(at >= DOWN[0] && at < DOWN[1] && ALLOWED.some(a => a.test(what)))) strange.push(`${at} ${what}`);
  }
  looked = logged.length;
}

/** After every evening. */
async function eveningCheck(day: string, practice: boolean): Promise<void> {
  for (const what of await newsPage.found(DB)) fault(`an evening has nothing to do with what the news page fetches: ${what}`);
  // The journal's manifests hold.
  const seen = await verifyJournal(onD1(DB), onR2(env.RAW), sim.now);
  if (seen.faults.length) fault(`the journal does not fit: ${JSON.stringify(seen.faults.slice(0, 3))}`);
  // Nothing is stuck.
  for (const r of await all<{ run_id: string; status: string }>("SELECT run_id, status FROM v_run_status WHERE status NOT IN ('complete', 'degraded', 'failed')")) fault(`the run ${r.run_id.slice(-10)} is still ${r.status}`);
  const run = await one<{ status: string; note: string | null }>('SELECT status, note FROM v_run_status WHERE run_id = ?', `daily-${me}-${day}`);
  if (!run) fault(`no run for ${day}`);
  const published = await one<{ note: string }>('SELECT note FROM publications WHERE id = ?', `daily-${me}-${day}`), may = ENDS[day] ?? { status: 'complete', published: true };
  if (run && (run.status !== may.status || (published !== null) !== may.published)) fault(`the evening of ${day} ended ${run.status} and published ${published ? 'something' : 'nothing'}: ${run.note ?? '-'}`);
  logCheck();
  tell(`evening ${day}: ${run?.status ?? 'none'} (${run?.note ?? '-'}); ${published?.note ?? 'nothing published'}`);
  for (const p of await all<{ symbol: string; status: string; day: string }>("SELECT p.symbol, s.status, substr(p.created_at, 1, 10) AS day FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE s.status IN ('awaiting_approval', 'approved', 'failed_recheck') AND p.created_at < ?", `${day}T21:00`)) fault(`the proposal of ${p.day} for ${p.symbol} is still ${p.status}`);
  for (const p of await all<{ symbol: string; day: string; status: string }>("SELECT p.symbol, substr(p.created_at, 1, 10) AS day, o.status FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id JOIN orders x ON x.proposal_id = p.id JOIN v_order_status o ON o.order_id = x.id WHERE s.status = 'confirmed' AND o.status IN ('filled', 'cancelled', 'expired', 'rejected')")) fault(`the order of ${p.day} for ${p.symbol} is ${p.status}, and its proposal is not closed`);
  const openAtBroker = new Set((await books.openOrders()).map(o => o.clientOrderId));
  for (const o of await all<{ symbol: string; purpose: string; status: string | null; ref: string; at: string }>("SELECT o.symbol, o.purpose, s.status, o.client_order_id AS ref, o.created_at AS at FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE COALESCE(s.status, '') NOT IN ('filled', 'cancelled', 'expired', 'rejected')")) {
    if (o.status !== 'waiting' && !(openAtBroker.has(o.ref))) fault(`the ${o.purpose} of ${o.symbol} from ${o.at.slice(0, 16)} is ${o.status ?? 'unheard of'} here and not open at the broker`);
  }
  // JRN-002: every row of the journal says what made it.
  const { lost } = await withoutCause(DB);
  if (Object.keys(lost).length) fault(`rows of the journal without a cause: ${JSON.stringify(lost)}`);
  if (practice) {
    if (day === '2026-12-21') {
      const two = await gate(2, sim.now), three = await gate(3, sim.now);
      if (!two.startsWith('2 evenings in a row have published')) fault(`the gate on two practice evenings: ${two}`);
      if (!three.includes('2 of 3 evenings in a row have published; the evening of 2026-12-19 did not begin')) fault(`the gate asked for three evenings: ${three}`);
    }
    return;
  }

  // Cash and holdings, from the journal alone, to the cent and to the last digit.
  const account = await books.account(), start = 10_000_000n;
  const fills = await all<{ symbol: string; side: string; qty: string; cents: number }>('SELECT o.symbol, o.side, f.qty, f.amount_cents AS cents FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?', me);
  const outside = await all<{ symbol: string | null; cents: number | null; change: string | null }>("SELECT symbol, amount_cents AS cents, detail_json ->> 'change' AS change FROM external_events WHERE account_id = ?", me);
  const cash = fills.reduce((sum, f) => sum + BigInt(f.side === 'buy' ? -Math.abs(f.cents) : Math.abs(f.cents)), start) + outside.reduce((sum, e) => sum + BigInt(e.cents ?? 0), 0n);
  if (cash !== account.cashCents) fault(`cash: the journal says ${cash}, the broker ${account.cashCents} cents`);
  const held = new Map<string, bigint>();
  for (const f of fills) held.set(f.symbol, (held.get(f.symbol) ?? 0n) + (f.side === 'buy' ? 1n : -1n) * d(f.qty));
  for (const e of outside) if (e.symbol && e.change) held.set(e.symbol, (held.get(e.symbol) ?? 0n) + BigInt(e.change));
  for (const p of positions) { if (held.get(p.symbol) !== p.qty) fault(`${p.symbol}: the journal has ${formatDecimal(held.get(p.symbol) ?? 0n)}, the broker ${formatDecimal(p.qty)}`); held.delete(p.symbol); }
  for (const [s, qty] of held) if (qty !== 0n) fault(`${s}: the journal has ${formatDecimal(qty)}, the broker none`);
  const last = await one<{ ok: number; note: string | null }>("SELECT ok, note FROM job_runs WHERE step = 'reconcile' AND agent = ? ORDER BY rowid DESC LIMIT 1", me);
  if (last?.ok !== 1 || (JSON.parse(last.note ?? '{"differences":["?"]}') as { differences: string[] }).differences.length) fault(`the last comparison with the broker: ${JSON.stringify(last)}`);

  // The screens say what the books say.
  const portfolio = await read('/api/portfolio', Portfolio), today = await read('/api/today', Today), card = await read('/api/scorecard', Scorecard), latest = await read('/api/runs/latest', Run);
  if (portfolio.cash_cents !== null && BigInt(portfolio.cash_cents) !== account.cashCents) fault(`Portfolio shows ${portfolio.cash_cents} cents in cash, the broker ${account.cashCents}`);
  const symbols = portfolio.holdings.map(h => h.symbol).sort().join();
  if (symbols !== positions.map(p => p.symbol).sort().join()) fault(`Portfolio shows ${symbols || 'nothing'} held, the broker ${positions.map(p => p.symbol).sort().join() || 'nothing'}`);
  // Where each cent of the change came from (APP-226): the parts add up, and nothing in these books is without a record.
  const { parts, not_explained: strangely, period } = await read('/api/profit-loss', ProfitLoss), split = await read('/api/allocation', Allocation);
  if (parts && parts.gain_cents + parts.income_cents + parts.fees_cents + parts.paid_cents + parts.not_explained_cents !== parts.change_cents) fault(`the parts of the change do not add up: ${JSON.stringify(parts)}`);
  if (parts?.not_explained_cents !== 0 && period) fault(`not explained on Profit and loss: ${JSON.stringify([period, parts, strangely])}`);
  if (split.cash?.value_cents !== portfolio.cash_cents || split.names.map(h => h.symbol).sort().join() !== symbols) fault('Allocation and Portfolio differ');
  if (!latest.run?.id.endsWith(day)) fault(`the newest run on screen is ${latest.run?.id ?? 'none'}`);
  if (today.mode !== 'paper') fault('Today does not say paper');
  // The line ends at the newest close, and its raw figure there is the account's own snapshot.
  const session = lastSession(sim.now), line = await one<{ line_json: string }>('SELECT line_json FROM value_lines WHERE account_id = ? ORDER BY london_date DESC, rowid DESC LIMIT 1', me);
  const point = line && (JSON.parse(line.line_json) as { points: { date: string; raw_cents: number }[] }).points.at(-1);
  const shot = await one<{ value: number }>("SELECT value_cents AS value FROM equity_snapshots WHERE account_id = ? AND reason = 'close' AND session_date = ? ORDER BY created_at LIMIT 1", me, session);
  if (session >= '2026-12-23' && !(day === '2026-12-28' && point?.date === '2026-12-24') && (point?.date !== session || point.raw_cents !== shot?.value)) fault(`the line ends ${point?.date ?? 'nowhere'} with ${point?.raw_cents ?? 0}, the close of ${session} was ${shot?.value ?? 'never taken'}`);
  if (day >= '2026-12-23' && card.trial === null) fault('the Scorecard knows of no trial');
}

/** The report of the week against the Scorecard on the same morning. */
async function saturdayCheck(friday: string): Promise<void> {
  const file = await env.RAW.get(`reports/weekly/${friday}.json`);
  if (!file) { fault(`no weekly report for ${friday}`); return; }
  const w = await file.json<Weekly>(), card = await read('/api/scorecard', Scorecard);
  const pairs: [string, unknown, unknown][] = [['since the start', w.result.since_start_bps, card.pentad_bps], ['buy and hold', w.result.buy_and_hold_bps, card.benchmark_bps], ['largest fall', w.result.max_drawdown_bps, card.max_drawdown_bps], ['calls right', w.score.calls.right, card.calls.right], ['final calls', w.score.calls.final, card.calls.total], ['let go', w.score.calls.letGo, card.calls.let_go], ['dividends added', w.result.dividends_added_cents, card.dividends_added_cents]];
  for (const [what, report, screen] of pairs) if (report !== screen) fault(`${what}: the report says ${String(report)}, the Scorecard ${String(screen)}`);
  if (w.result.spy_bps === null) fault('the report does not know what SPY did');
  tell(`report to ${friday}: ${w.result.since_start_bps} bps, buy and hold ${w.result.buy_and_hold_bps}, SPY ${w.result.spy_bps}; runs ${JSON.stringify(w.week.runs)}; conditions met ${w.conditions.filter(c => c.met).map(c => c.n).join()}; discipline ${w.conditions[5]!.value}`);
}


async function fire(cron: string, ms: number): Promise<void> {
  await worker.scheduled({ cron, scheduledTime: ms, noRetry: () => undefined }, env).catch((error: unknown) => { logged.push(`${sim.now} cron ${cron}: ${String(error)}`); });
}

beforeAll(async () => {
  await Watch.plant(bindings.RAW, '2026-12-20T20:40:00.000Z');
  serveKeys();
  const keysOnly = vi.mocked(globalThis.fetch).getMockImplementation()!, provider = providers(() => sim.ms, () => down);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => { const url = String(input instanceof Request ? input.url : input); return url.includes('cloudflareaccess.com') ? keysOnly(input, init) : provider(new Request(input, init)); });
  for (const how of ['error', 'warn'] as const) vi.spyOn(console, how).mockImplementation((...said) => { logged.push(`${sim.now} ${said.map(String).join(' ').slice(0, 300)}`); });
  seams.sleep = ms => sim.pass(ms);
  env.DAILY_RUN = sim.workflow<{ londonDate: string }>((event, step) => of(DailyRun).run(event, step), (id, output) => { ended[id] = output; });
  env.EXPORT_DATABASE = sim.workflow<{ londonDate: string }>((event, step) => of(ExportDatabase).run(event, step), (id, output) => { ended[id] = output; });
  await saveUniverse(DB, '2026-12-20', listOf(), sim.now);
  await play();
}, 1_800_000);
afterAll(() => { vi.useRealTimers(); });

/** All of it, once; the tests below look at what came of it. */
async function play(): Promise<void> {
  const script = [...SCRIPT], checks = ['2026-12-20', '2026-12-21', ...(WHOLE ? ['2026-12-22', ...Array.from({ length: 10 }, (_, k) => addDay('2026-12-23', k))] : [])];
  sim.onMinute = async ms => {
    const at = new Date(ms).toISOString().slice(0, 16);
    while (script[0] && script[0][0] <= at) { const [, what, act] = script.shift()!; tell(what); try { await act(); } catch (error) { fault(`${what}: ${error instanceof Error ? error.message : String(error)}`); } }
    for (const cron of CRONS) if (isDue(cron, ms) && !(late && cron === '15 21 * * *')) await fire(cron, ms);
    me ||= (await one<{ id: string }>('SELECT id FROM accounts'))?.id ?? '';
    await everyMinuteCheck(ms);
  };
  for (const day of checks) {
    await sim.until(Date.parse(`${day}T23:30:00Z`));
    await eveningCheck(day, day < '2026-12-22');
    if (new Date(day).getUTCDay() === 5) { await sim.until(Date.parse(`${addDay(day, 1)}T06:45:00Z`)); await saturdayCheck(day); }
  }
  practised = (await all<{ p: string }>("SELECT substr(created_at, 1, 10) || ' ' || symbol || ' ' || initial_status AS p FROM proposals WHERE mode = 'dry' ORDER BY 1")).map(x => x.p);
  if (!WHOLE) { if (faults.length + strange.length) console.log(story.join('\n')); return; }
  await sim.until(Date.parse('2027-01-04T16:00:00Z'));
  row = await gate(10, '2027-01-01T23:30:00Z');
  logCheck();
  if (heldNow('NOVA') !== 0n) fault('NOVA was to be sold at the first opening of the year and is still held');
  // Every night the screens were held against the journal and each other (APP-251).
  const nights = await all<{ id: string; ok: number; note: string | null }>("SELECT id, ok, note FROM job_runs WHERE step = 'money agrees' ORDER BY rowid");
  for (const n of nights) if (n.ok !== 1) fault(`the screens and the journal disagree: ${n.id} ${n.note ?? 'could not be compared'}`);
  if (!nights.some(n => (JSON.parse(n.note ?? '{}') as { whole?: boolean }).whole)) fault(`no night compared everything: ${nights.length} nights`);
  const orders = await all<{ symbol: string; side: string; purpose: string; qty: string; status: string; filled: string | null; note: string | null; at: string }>('SELECT o.symbol, o.side, o.purpose, o.qty, s.status, s.filled_qty AS filled, s.note, o.created_at AS at FROM orders o JOIN v_order_status s ON s.order_id = o.id ORDER BY o.rowid');
  became = orders.filter(o => o.purpose !== 'stop' || o.status === 'filled').map(o => `${o.at.slice(0, 10)} ${o.purpose} ${o.symbol}: ${o.status} ${o.filled ?? '0'} of ${o.qty}`);
  const notices = await all<{ at: string; title: string; body: string }>('SELECT created_at AS at, title, body FROM notifications ORDER BY rowid');
  console.log(faults.length + strange.length === 0 && became.join() === BECAME.join() ? 'played to the end' : ['STORY', ...story, '', 'ORDERS', ...orders.map(o => `${o.at.slice(0, 16)} ${o.purpose} ${o.side} ${o.symbol} ${o.qty}: ${o.status} ${o.filled ?? ''} ${o.note ?? ''}`), '', 'HELD', ...positions.map(p => `${p.symbol} ${formatDecimal(p.qty)}`), '', 'NOTICES', ...notices.map(n => `${n.at.slice(0, 16)} ${n.title}: ${n.body}`), '', `LOG (${logged.length})`, ...logged.slice(0, 60), '', `FAULTS (${faults.length})`, ...faults, ...strange].join('\n'));
}

let became: string[] = [], practised: string[] = [], row = '';
test('the practice evenings propose what the manager chose, under the rules of today', () => { expect(practised).toEqual([`2026-12-20 ${COIN} awaiting_approval`, '2026-12-21 NOVA awaiting_approval', '2026-12-21 PART awaiting_approval']); });
test('DAT-061: a practice evening asks for no bar within the day: those are the screens\u2019 alone', async () => {
  const asked = (await all<{ endpoint: string }>('SELECT DISTINCT endpoint FROM raw_fetches')).map(r => r.endpoint);
  expect([asked.includes('alpaca.stock_bars'), asked.filter(e => e.startsWith('alpaca.day_'))]).toEqual([true, []]);
});
test.runIf(!WHOLE)('the two practice evenings alone: nothing is as it should not be, and no error is logged', () => { expect([faults, strange]).toEqual([[], []]); });
test.runIf(WHOLE)('two practice evenings, ten with the pretend broker and the days between them: nothing is as it should not be', () => { expect(faults).toEqual([]); });
test.runIf(WHOLE)('each order became what it had to', () => { expect(became).toEqual(BECAME); });
// The evening that Alpaca was down breaks the row: a gate that counted past it would pass on evenings that never published.
test.runIf(WHOLE)('the gate of Phase 4 counts the ten evenings back to the one that did not publish', () => { expect(row).toContain('4 of 10 evenings in a row have published; the evening of 2026-12-28 '); });
test.runIf(WHOLE)('the Worker logged no error but that Alpaca did not answer, while it did not', () => { expect(strange).toEqual([]); expect(logged.length).toBeGreaterThan(0); });
