// APP-263: how the last day went, from the stored closes, the trades and what was paid in. Figures are invented.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import type { AccountAt } from '@pentad/core/profit';
import { sinceClose } from '@pentad/core/last-day';
import { approve } from '../src/broker/decide.ts';
import { tick } from '../src/broker/watch.ts';
import { reconcile } from '../src/broker/reconcile.ts';
import { sinceLastClose } from '../src/broker/state.ts';
import { COMPARED } from '../src/run/collect.ts';
import { addBars } from '../src/storage/bars.ts';
import { lastDayOf, shownAs } from '../src/routes/last-day.ts';
import { holdingsOf } from '../src/routes/holdings.ts';
import { MORNING as MORNING_OPEN, bench, confirm, db, pid } from './broker/bench.ts';
import { d } from './broker/market.ts';

let n = 0, me = '';
beforeEach(() => { me = `last-day-${++n}`; });
const put = (table: string, row: Record<string, unknown>): Promise<unknown> => env.DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const at = (symbol: string, qty: string, cents: number): { symbol: string; qty: string; price: null; value_cents: number } => ({ symbol, qty, price: null, value_cents: cents });
const close = async (day: string, cash: number, ...held: ReturnType<typeof at>[]): Promise<void> => {
  const invested = held.reduce((sum, h) => sum + h.value_cents, 0);
  await put('equity_snapshots', { id: `${me}:${day}`, account_id: me, taken_at: `${day}T21:00:00Z`, session_date: day, reason: 'close', value_cents: cash + invested, cash_cents: cash, invested_cents: invested, positions_json: JSON.stringify(held), created_at: `${day}T21:05:00Z` });
};
const shown = (when: string, cash: bigint, ...held: [string, string, bigint][]): AccountAt => ({ at: when, cashCents: cash, holdings: held.map(([symbol, qty, valueCents]) => ({ symbol, qty: d(qty), valueCents })) });
const NOON = '2026-12-30T17:00:00.000Z', MORNING = '2026-12-30T08:00:00.000Z';
const ask = (now: string, account: AccountAt | null, symbol?: string) => lastDayOf(env.DB, me, 'paper', { at: account?.at ?? now, written: account?.at ?? now }, account, now, symbol);
const two = async (): Promise<void> => { await close('2026-12-28', 90_000, at('AAA', '1', 10_000)); await close('2026-12-29', 90_000, at('AAA', '1', 10_400)); };

test('in the morning the day that is over, from the opening on since its close; a name alone the same way', async () => {
  await two();
  const now = shown(NOON, 90_000n, ['AAA', '1', 10_140n]);
  expect(await ask(MORNING, { ...now, at: MORNING })).toEqual({ from: '2026-12-28', to: '2026-12-29', change_cents: 400, change_bps: 40, largest: { symbol: 'AAA', change_cents: 400 } });
  expect(await ask(NOON, now)).toEqual({ from: '2026-12-29', to: null, change_cents: -260, change_bps: -26, largest: { symbol: 'AAA', change_cents: -260 } });
  expect(await ask(MORNING, { ...now, at: MORNING }, 'AAA')).toEqual({ from: '2026-12-28', to: '2026-12-29', change_cents: 400, change_bps: 400, largest: null });
  expect(await ask(NOON, now, 'AAA')).toEqual({ from: '2026-12-29', to: null, change_cents: -260, change_bps: -250, largest: null });
  expect(await ask(NOON, now, 'BBB')).toBeNull(); // not held then
});

test('money paid in is no gain, and a holding without a price makes the day not known, never zero', async () => {
  await two();
  await put('external_events', { id: pid(), account_id: me, kind: 'transfer', symbol: null, amount_cents: 50_000, detail_json: '{"day":"2026-12-30"}', broker_time: '2026-12-30T15:00:00Z', created_at: NOON });
  expect(await ask(NOON, shown(NOON, 140_000n, ['AAA', '1', 10_500n]))).toMatchObject({ change_cents: 100, change_bps: 10 });
  expect(await ask(NOON, null)).toEqual({ from: '2026-12-29', to: null, change_cents: null, change_bps: null, largest: null });
  expect(await ask(NOON, null, 'AAA')).toEqual({ from: '2026-12-29', to: null, change_cents: null, change_bps: null, largest: null });
  expect(await ask(MORNING, null)).toMatchObject({ to: '2026-12-29', change_cents: 400 }); // that day is stored whole
});

test('APP-264: the name with the largest change in money is named, one sold since too, and money paid in is none', async () => {
  await close('2026-12-29', 90_000, at('AAA', '1', 10_400), at('BBB', '2', 8_000), at('CCC', '1', 5_000));
  const row = (kind: string, symbol: string | null, cents: number, change: string | null) => put('external_events', { id: pid(), account_id: me, kind, symbol, amount_cents: cents, detail_json: JSON.stringify({ day: '2026-12-30', change: change && d(change).toString() }), broker_time: '2026-12-30T15:00:00Z', created_at: NOON });
  await row('transfer', null, 50_000, null);
  expect(await ask(NOON, shown(NOON, 140_000n, ['AAA', '1', 10_500n], ['BBB', '2', 7_600n], ['CCC', '1', 5_399n]))).toMatchObject({ largest: { symbol: 'BBB', change_cents: -400 } });
  await row('trade', 'CCC', 5_450, '-1');
  expect(await ask(NOON, shown(NOON, 145_450n, ['AAA', '1', 10_500n], ['BBB', '2', 7_600n]))).toMatchObject({ largest: { symbol: 'CCC', change_cents: 450 } });
});

test('a holiday, a weekend and the first two closes', async () => {
  await two();
  await put('signals', { name: `market_day:${me}`, state: 'ok', since: NOON, about: JSON.stringify({ day: '2026-12-30', session: null }), checked_at: NOON });
  expect(await ask(NOON, shown(NOON, 90_000n, ['AAA', '1', 10_140n]))).toMatchObject({ from: '2026-12-28', to: '2026-12-29' });
  me = `last-day-${++n}`; await close('2026-12-31', 1_000); await close('2027-01-01', 1_010);
  for (const now of ['2027-01-02T18:00:00.000Z', '2027-01-03T18:00:00.000Z']) expect(await ask(now, shown(now, 1_020n))).toMatchObject({ from: '2026-12-31', to: '2027-01-01', change_cents: 10 });
  me = `last-day-${++n}`; expect(await ask(NOON, shown(NOON, 1n))).toBeNull();
  await close('2026-12-29', 1_000);
  expect([await ask(MORNING, shown(MORNING, 1_010n)), await ask(NOON, shown(NOON, 1_010n))]).toEqual([null, { from: '2026-12-29', to: null, change_cents: 10, change_bps: 100, largest: null }]);
});

test('a name bought since then is measured against what was paid, and the account against what the daily loss limit measures from', async () => {
  const PRICES = { NOVA: [['2026-12-29T14:30:00Z', '412.6'], ['2026-12-29T16:00:00Z', '420'], ['2026-12-30T14:30:00Z', '413'], ['2026-12-30T17:00:00Z', '400']].map(([when, price]) => ({ at: when!, price: d(price!) })) };
  const b = await bench(undefined, { prices: PRICES }), id = pid(), terms = await b.propose(id);
  await approve(b.desk, id); await confirm(b.desk, id, terms);
  b.clock.now = MORNING_OPEN;
  for (let k = 0; k < 3; k++) await tick(b.desk, b.account);
  b.clock.now = '2026-12-30T17:30:00Z';
  const of = (await holdingsOf(db, b.desk, b.account))!, now = b.desk.now(), since = await sinceLastClose(b.desk, b.account, now), loss = sinceClose(of.valueCents!, since.closeValueCents, since.netFlowsCents)!;
  const whole = await lastDayOf(db, b.account, 'paper', of, shownAs(of), now), own = await lastDayOf(db, b.account, 'paper', of, shownAs(of), now, 'NOVA');
  expect(whole).toMatchObject({ to: null, change_cents: Number(loss.changeCents) });
  expect(loss.changeCents).toBeLessThan(0n);
  // 9.895 bought at $413.00, which is $4,086.64, and worth $3,958.00: all of the day's loss, and 3.15% of what was paid.
  expect(own).toEqual({ ...whole, change_cents: -12_864, change_bps: -315, largest: null });
  expect(whole!.change_cents).toBe(-12_864);
});

test('a deposit dated the day of the close is no gain, listed before the close was written or after it: on the line and for the loss limit alike', async () => {
  for (const [seenAt, paid] of [['2026-12-29T21:02:00Z', 0n], ['2026-12-29T22:30:00Z', 5_000_000n], ['2026-12-30T14:00:00Z', 5_000_000n]] as const) {
    const b = await bench('2026-12-29T20:55:00Z'), line = async () => { const of = (await holdingsOf(db, b.desk, b.account))!; return lastDayOf(db, b.account, 'paper', of, shownAs(of), b.desk.now()); };
    await reconcile(b.desk, b.account);
    const close_ = async (): Promise<void> => { b.clock.now = '2026-12-29T21:05:00Z'; await reconcile(b.desk, b.account); }; // it stores the close
    if (paid > 0n) await close_();
    b.clock.now = seenAt;
    b.broker.outside({ symbol: null, side: null, qty: null, price: null, kind: 'deposit', amountCents: 5_000_000n }, true, '2026-12-29');
    await reconcile(b.desk, b.account);
    if (paid === 0n) await close_();
    b.clock.now = '2026-12-30T17:30:00Z';
    expect(await sinceLastClose(b.desk, b.account, b.desk.now())).toEqual({ closeValueCents: paid > 0n ? 10_000_000n : 15_000_000n, netFlowsCents: paid });
    expect(await line()).toMatchObject({ from: '2026-12-29', to: null, change_cents: 0, change_bps: 0 });
  }
});

test('money paid in or out after the value that is shown is neither a loss nor a gain: that value does not hold it', async () => {
  for (const broker_time of [null, '2026-12-30T22:00:00Z']) for (const cents of [5_000_000, -5_000_000]) {
    me = `last-day-${++n}`; await close('2026-12-29', 10_000_000); await close('2026-12-30', 10_020_000);
    await put('external_events', { id: pid(), account_id: me, kind: 'transfer', symbol: null, amount_cents: cents, detail_json: broker_time === null ? '{"day":"2026-12-30"}' : '{}', broker_time, created_at: '2026-12-30T22:00:00Z' });
    const now = '2026-12-30T22:30:00.000Z', stored = shown('2026-12-30T21:05:00.000Z', 10_020_000n), live = shown(now, 10_020_000n + BigInt(cents));
    // Seen between the time the newest close is for and the minute it was read: that value holds it.
    if (broker_time === null) expect(await lastDayOf(env.DB, me, 'paper', { at: '2026-12-30T21:00:00Z', written: '2026-12-30T22:05:00Z' }, live, now)).toMatchObject({ change_cents: 20_000 });
    for (const account of [stored, live]) expect(await ask(now, account)).toMatchObject({ from: '2026-12-29', to: null, change_cents: 20_000 });
  }
});

test('with the close of a trading day missing in between the change is not known, and never one day\'s', async () => {
  for (const trace of ['run', 'price'] as const) {
    me = `last-day-${++n}`; await close('2026-12-24', 1_000); await close('2026-12-29', 1_050);
    const ask_ = () => ask(MORNING, shown(MORNING, 1_050n));
    if (trace === 'run') {
      expect(await ask_()).toMatchObject({ from: '2026-12-24', to: '2026-12-29', change_cents: 50 }); // nothing tells of a day between
      await put('runs', { id: `daily-${me}-2026-12-28`, account_id: me, london_date: '2026-12-28', us_session_date: '2026-12-28', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: '2026-12-28T21:15:00Z' });
    } else await addBars(env.DB, [{ symbol: COMPARED, sessionDate: '2026-12-28', open: '1', high: '1', low: '1', close: '1', volume: '1', source: 'sip', rawId: 'r', fetchedAt: '2026-12-28T22:00:00.000Z' }]);
    expect(await ask_()).toEqual({ from: '2026-12-24', to: '2026-12-29', change_cents: null, change_bps: null, largest: null });
    expect(await ask(NOON, shown(NOON, 1_060n))).toMatchObject({ from: '2026-12-29', to: null, change_cents: 10 }); // since the last close it is known
  }
});

test('a name in per cent is of what it was worth at the close and what was put in since: no older purchase, and no sale', async () => {
  await two();
  const trade = (when: string, cents: number, change: string): Promise<unknown> => put('external_events', { id: pid(), account_id: me, kind: 'trade', symbol: 'AAA', amount_cents: cents, detail_json: JSON.stringify({ day: when.slice(0, 10), change: d(change).toString() }), broker_time: when, created_at: NOON });
  await trade('2026-12-26T15:00:00Z', -9_000, '1'); await trade('2026-12-30T15:00:00Z', -10_300, '1'); await trade('2026-12-30T16:00:00Z', 5_200, '-0.5');
  // $156.00 and the $52.00 of the sale, against $104.00 and $103.00: $1.00 of $207.00.
  expect(await ask(NOON, shown(NOON, 84_900n, ['AAA', '1.5', 15_600n]), 'AAA')).toEqual({ from: '2026-12-29', to: null, change_cents: 100, change_bps: 48, largest: null });
});

test('without the broker\'s calendar a weekday opens at 9:30 in New York, to the minute', async () => {
  await two();
  const open = async (now: string): Promise<boolean> => (await ask(now, shown(now, 90_000n, ['AAA', '1', 10_140n])))!.to === null;
  expect([await open('2026-12-30T14:29:59.000Z'), await open('2026-12-30T14:30:00.000Z')]).toEqual([false, true]);
});

test('the account as shown is not whole as soon as one holding has no price', () => {
  const held = (valueCents: bigint | null) => ({ at: '2026-12-30T17:00:00Z', cashCents: 5n, held: [{ symbol: 'AAA', qty: 1n, valueCents: 7n }, { symbol: 'BBB', qty: 1n, valueCents }] });
  expect(shownAs(held(null))).toBeNull();
  expect(shownAs(held(0n))).toMatchObject({ at: NOON, holdings: [{ valueCents: 7n }, { valueCents: 0n }] });
});

test('a name whose number fits no record is not known', async () => {
  await two();
  // It could be the largest, so none is named (APP-264).
  expect(await ask(NOON, shown(NOON, 90_000n, ['AAA', '3', 31_000n]))).toMatchObject({ change_cents: 20_600, largest: null });
  await close('2026-12-30', 90_000, at('AAA', '1', 10_400), at('BBB', '1', 5_000));
  const next = '2026-12-31T17:00:00.000Z';
  expect(await ask(next, shown(next, 90_000n, ['AAA', '3', 31_000n], ['BBB', '1', 5_100n]))).toMatchObject({ from: '2026-12-30', largest: null });
  expect(await ask(next, shown(next, 90_000n, ['AAA', '1', 10_400n], ['BBB', '1', 5_100n]))).toMatchObject({ largest: { symbol: 'BBB', change_cents: 100 } });
  expect(await ask(NOON, shown(NOON, 90_000n, ['AAA', '3', 31_000n]), 'AAA')).toEqual({ from: '2026-12-29', to: null, change_cents: null, change_bps: null, largest: null });
});
