import test from 'node:test';
import assert from 'node:assert/strict';
import { changeBps, movers, periodChangeBps, search, sectorTrends, type ListedName } from '../src/discover.ts';

const n = (symbol: string, change: bigint | null, sector = 'Cloud', name = symbol, assetClass: ListedName['assetClass'] = 'us_equity'): ListedName =>
  ({ symbol, name, assetClass, sector, changeBps: change });
const symbols = (list: ListedName[]): string[] => list.map(x => x.symbol);

test('changes round half away from zero, both ways', () => {
  const cases: [bigint | null | undefined, bigint | null | undefined, bigint | null][] = [
    [101n, 100n, 100n], [99n, 100n, -100n], [100n, 100n, 0n],
    [20_001n, 20_000n, 1n], [19_999n, 20_000n, -1n], [20_002n, 20_001n, 0n], [20_000n, 20_001n, 0n],
    [null, 100n, null], [100n, undefined, null], [100n, 0n, null], [0n, 100n, null],
  ];
  for (const [now, then, bps] of cases) assert.equal(changeBps(now, then), bps, `${now} from ${then}`);
});

test('a period looks back its own number of closes, and says nothing without them', () => {
  const closes = Array.from({ length: 31 }, (_, k) => BigInt(1000 + k)); // the last is 1030
  const from = (k: number) => changeBps(1030n, BigInt(1030 - k));
  assert.equal(periodChangeBps(closes, 'us_equity', 'day'), from(1));
  assert.equal(periodChangeBps(closes, 'us_equity', 'week'), from(5));
  assert.equal(periodChangeBps(closes, 'us_equity', 'month'), from(21));
  assert.equal(periodChangeBps(closes, 'crypto', 'week'), from(7));
  assert.equal(periodChangeBps(closes, 'crypto', 'month'), from(30));
  assert.equal(periodChangeBps(closes.slice(1), 'crypto', 'month'), null);
  assert.equal(periodChangeBps([], 'crypto', 'day'), null);
});

test('movers reproduce the mockup\'s order (screen 05), up or down alike', () => {
  const names = [n('NOVA', 180n), n('ORBT', 40n), n('VOLT', -120n), n('KITE', -290n), n('NONE', null), n('LUMA', 420n)];
  assert.deepEqual(symbols(movers(names, 5)), ['LUMA', 'KITE', 'NOVA', 'VOLT', 'ORBT']);
  assert.deepEqual(symbols(movers(names, 2)), ['LUMA', 'KITE']);
  assert.deepEqual(symbols(movers([n('B', 10n), n('A', -10n)], 5)), ['A', 'B']);
});

test('sector trends weigh members equally', () => {
  const names = [n('A', 300n), n('B', -100n), n('C', null), n('D', -50n, 'Energy'), n('E', 10n, 'Banks'), n('F', -10n, 'Banks'), n('G', null, 'Empty')];
  assert.deepEqual(sectorTrends(names), [
    { sector: 'Banks', members: 2, changeBps: 0n, direction: 'flat' },
    { sector: 'Cloud', members: 2, changeBps: 100n, direction: 'up' },
    { sector: 'Energy', members: 1, changeBps: -50n, direction: 'down' },
  ]);
});

test('search: tickers first, then names; the group filter', () => {
  const names = [n('NOVA', 0n, 'Cloud', 'Novaline Systems'), n('MERI', 0n, 'Cloud', 'Meridian Cloud'), n('ORBT', 0n, 'Crypto', 'Orbit', 'crypto'), n('CLO', 0n, 'Cloud', 'Other')];
  assert.deepEqual(symbols(search(names, ' clo ')), ['CLO', 'MERI']);
  assert.deepEqual(symbols(search(names, 'ORB', 'us_equity')), []);
  assert.deepEqual(symbols(search(names, 'orb', 'crypto')), ['ORBT']);
  assert.deepEqual(symbols(search(names, '')), ['CLO', 'MERI', 'NOVA', 'ORBT']);
  assert.deepEqual(symbols(search(names, 'zzz')), []);
});
