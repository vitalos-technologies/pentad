// DAT-013: the listed splits as they are stored. Rows are never deleted, so each test has names of its own.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import type { PriceChange, Stored } from '../src/providers/types.ts';
import { addSplits, splitsAsOf } from '../src/storage/splits.ts';

const DB = bindings.DB, END = '2027-12-31T00:00:00.000Z';
const split = (symbol: string, rates: [string, string] | null, over: Partial<PriceChange> = {}): PriceChange => ({ symbol, kind: 'forward_split', exDate: '2027-01-11', factor: null, rates, ...over });
/** One evening's list for these names. */
const hear = (day: string, symbols: string[], rows: PriceChange[], over: { bad?: number; complete?: boolean } = {}): ReturnType<typeof addSplits> => {
  const at = `${day}T21:20:00.000Z`;
  return addSplits(DB, symbols, { rows: rows.map((r): PriceChange & Stored => ({ ...r, rawId: 'r', fetchedAt: at })), bad: 0, complete: true, ...over }, day, at);
};
const seen = async (symbol: string, asOf = END): Promise<string[]> => (await splitsAsOf(DB, [symbol], asOf)).map(s => `${s.exDate} ${s.newRate}:${s.oldRate}`);
const rows = async (symbol: string): Promise<number | null> => DB.prepare('SELECT COUNT(*) AS n FROM listed_splits WHERE symbol = ?').bind(symbol).first<number>('n');

test('a split is stored once with both its rates, and the same list again adds nothing', async () => {
  expect(await hear('2026-12-28', ['A1'], [split('A1', ['1', '3'], { kind: 'reverse_split' }), split('A1', null, { kind: 'cash_dividend' })])).toEqual({ added: 1, unclear: 0 });
  expect(await hear('2026-12-29', ['A1'], [split('A1', ['1', '3'], { kind: 'reverse_split' })])).toEqual({ added: 0, unclear: 0 });
  expect(await splitsAsOf(DB, ['A1'], END)).toEqual([{ symbol: 'A1', kind: 'reverse_split', exDate: '2027-01-11', newRate: '1', oldRate: '3', fetchedAt: '2026-12-28T21:20:00.000Z' }]);
});

test('a stock dividend is stored like a split', async () => {
  await hear('2026-12-28', ['A7'], [split('A7', ['1.05', '1'], { kind: 'stock_dividend' })]);
  expect(await seen('A7')).toEqual(['2027-01-11 1.05:1']);
});

test('a split that moves to another day or changes its rate is told as it is now, and as it was then', async () => {
  await hear('2026-12-28', ['A2'], [split('A2', ['2', '1'])]);
  await hear('2026-12-29', ['A2'], [split('A2', ['3', '1'], { exDate: '2027-01-12' })]);
  expect([await seen('A2'), await seen('A2', '2026-12-28T23:00:00.000Z')]).toEqual([['2027-01-12 3:1'], ['2027-01-11 2:1']]);
  await hear('2026-12-30', ['A2'], [split('A2', ['4', '1'], { exDate: '2027-01-12' })]);
  expect(await seen('A2')).toEqual(['2027-01-12 4:1']);
  await hear('2026-12-31', ['A2'], [split('A2', ['2', '1'])]); // back to its first day
  expect([await seen('A2'), await rows('A2')]).toEqual([['2027-01-11 2:1'], 6]);
});

test('only a list read whole takes a split away, and never one whose day is over', async () => {
  await hear('2026-12-28', ['A3', 'B3'], [split('A3', ['2', '1']), split('B3', ['2', '1'])]);
  await hear('2026-12-29', ['A3'], [], { complete: false });
  await hear('2026-12-29', ['A3'], [], { bad: 1 });
  await hear('2027-02-20', ['A3'], []); // long past: out of the window that is asked for
  expect(await seen('A3')).toEqual(['2027-01-11 2:1']);
  await hear('2027-01-11', ['B3'], []); // on the day itself
  expect(await seen('B3')).toEqual([]);
});

test('a name nobody asked about keeps its split', async () => {
  await hear('2026-12-28', ['A4', 'B4'], [split('A4', ['2', '1'])]);
  await hear('2026-12-29', ['B4'], []);
  expect(await seen('A4')).toEqual(['2027-01-11 2:1']);
});

test('two listings of one split that disagree are left out and counted, and take nothing away', async () => {
  await hear('2026-12-28', ['A5'], [split('A5', ['2', '1'])]);
  expect(await hear('2026-12-29', ['A5'], [split('A5', ['2', '1']), split('A5', ['3', '1']), split('A5', ['2', '1'])])).toEqual({ added: 0, unclear: 1 });
  expect(await hear('2026-12-29', ['A5'], [split('A5', ['2', '1']), split('A5', ['2', '1'])])).toEqual({ added: 0, unclear: 0 });
  expect(await seen('A5')).toEqual(['2027-01-11 2:1']);
});

test('a row can be neither changed nor removed', async () => {
  await hear('2026-12-28', ['A6'], [split('A6', ['2', '1'])]);
  for (const sql of ["UPDATE listed_splits SET new_rate = '9' WHERE symbol = 'A6'", "DELETE FROM listed_splits WHERE symbol = 'A6'"]) await expect(DB.prepare(sql).run()).rejects.toThrow('journal is immutable: listed_splits');
});
