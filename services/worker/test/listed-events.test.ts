// DAT-013: dividends, spin-offs and mergers as they are stored. Rows are never deleted, so each test has names of its own.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import type { PriceChange, Stored } from '../src/providers/types.ts';
import { addEvents, listedEventsAsOf } from '../src/storage/events.ts';

const DB = bindings.DB, END = '2027-12-31T00:00:00.000Z';
const dividend = (symbol: string, id: string | null, amount: string | null, over: Partial<PriceChange> = {}): PriceChange => ({ id, symbol, kind: 'cash_dividend', exDate: '2027-01-11', factor: null, amount, currency: null, ...over });
const hear = (day: string, symbols: string[], rows: PriceChange[], over: { bad?: number; complete?: boolean } = {}): ReturnType<typeof addEvents> => {
  const at = `${day}T21:20:00.000Z`;
  return addEvents(DB, symbols, { rows: rows.map((r): PriceChange & Stored => ({ ...r, rawId: 'r', fetchedAt: at })), bad: 0, complete: true, ...over }, day, at);
};
const seen = async (symbol: string, asOf = END): Promise<string[]> => (await listedEventsAsOf(DB, [symbol], asOf)).map(e => `${e.exDate} ${e.kind} ${e.amount ?? '-'} ${e.currency ?? '-'}`);

test('a regular and a special dividend on one day are two events, and the same list again adds nothing', async () => {
  const both = [dividend('A1', 'a1-1', '0.25'), dividend('A1', 'a1-2', '3', { currency: 'CAD' })];
  expect(await hear('2026-12-28', ['A1'], both)).toEqual({ added: 2, unclear: 0 });
  expect(await hear('2026-12-29', ['A1'], both)).toEqual({ added: 0, unclear: 0 });
  expect(await seen('A1')).toEqual(['2027-01-11 cash_dividend 0.25 -', '2027-01-11 cash_dividend 3 CAD']);
});

test('spin-offs and mergers are kept without an amount, and other kinds are not kept', async () => {
  const kinds = ['spin_off', 'cash_merger', 'stock_merger', 'stock_and_cash_merger', 'forward_split', 'name_change'];
  expect(await hear('2026-12-28', ['A2'], kinds.map((kind, k) => dividend('A2', `a2-${k}`, null, { kind })))).toEqual({ added: 4, unclear: 0 });
  expect(await seen('A2')).toEqual(kinds.slice(0, 4).map(k => `2027-01-11 ${k} - -`));
});

test('an event that moves or changes its amount is told as it is now, and as it was then', async () => {
  await hear('2026-12-28', ['A3'], [dividend('A3', 'a3', '0.25')]);
  await hear('2026-12-29', ['A3'], [dividend('A3', 'a3', '0.3', { exDate: '2027-01-12' })]);
  expect([await seen('A3'), await seen('A3', '2026-12-28T23:00:00.000Z')]).toEqual([['2027-01-12 cash_dividend 0.3 -'], ['2027-01-11 cash_dividend 0.25 -']]);
});

test('only a list read whole takes an event away, and never one whose day is over', async () => {
  await hear('2026-12-28', ['A4', 'B4'], [dividend('A4', 'a4', '1'), dividend('B4', 'b4', '1')]);
  await hear('2026-12-29', ['A4'], [], { complete: false });
  await hear('2026-12-29', ['A4'], [], { bad: 1 });
  await hear('2026-12-29', ['A4'], [dividend('A4', null, '1')]); // it may be this one
  await hear('2027-02-20', ['A4'], []);
  expect(await seen('A4')).toEqual(['2027-01-11 cash_dividend 1 -']);
  await hear('2027-01-11', ['B4'], []);
  expect(await seen('B4')).toEqual([]);
});

test('no id, no readable amount and two that disagree are counted and change nothing', async () => {
  await hear('2026-12-28', ['A5'], [dividend('A5', 'a5', '1')]);
  expect(await hear('2026-12-29', ['A5'], [dividend('A5', 'a5', null)])).toEqual({ added: 0, unclear: 1 });
  expect(await hear('2026-12-30', ['A5'], [dividend('A5', 'a5', '1'), dividend('A5', 'a5', '2')])).toEqual({ added: 0, unclear: 1 });
  expect(await hear('2026-12-31', ['A5'], [dividend('A5', 'a5', '1'), dividend('A5', null, '2')])).toEqual({ added: 0, unclear: 1 });
  expect(await seen('A5')).toEqual(['2027-01-11 cash_dividend 1 -']);
});

test('a row can be neither changed nor removed', async () => {
  await hear('2026-12-28', ['A6'], [dividend('A6', 'a6', '1')]);
  for (const sql of ["UPDATE listed_events SET amount = '9' WHERE symbol = 'A6'", "DELETE FROM listed_events WHERE symbol = 'A6'"]) await expect(DB.prepare(sql).run()).rejects.toThrow('journal is immutable: listed_events');
});
