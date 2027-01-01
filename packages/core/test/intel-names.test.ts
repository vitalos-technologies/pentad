// INT-020: a symbol whose name in the pool isn't the one we describe collects no stories until that is put right. The names are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import entities from '../../../config/entities.json' with { type: 'json' };
import { matchRow } from '../src/intel/match.ts';
import { checkNames, coreOf } from '../src/intel/names.ts';

test('what kind of paper or firm it is does not count', () => {
  for (const n of ['Alpha Example Inc. Class A Common Stock', 'The Alpha Example Company', 'Alpha Example plc American Depositary Shares, each representing two Ordinary Shares', 'ALPHA EXAMPLE S.A.B. de C.V. (New)', 'Alpha Example / US Dollar']) assert.equal(coreOf(n), 'alpha example', n);
  assert.equal(coreOf('Capital American New York Ltd'), 'capital american new york');
});

test("the pool's names of our own companies fit", () => {
  const pool = [['T', 'AT&T Inc.'], ['BRK.B', 'Berkshire Hathaway Inc. New Common Stock Class B'], ['COF', 'Capital One Financial Corporation'], ['BP', 'BP p.l.c. Common Stock'], ['PHG', 'Koninklijke Philips N.V. NY Registry Shares'], ['MCD', "McDonald's Corporation"], ['JPM', 'JP Morgan Chase & Co. Common Stock'], ['MSTR', 'Strategy Inc Common Stock Class A'], ['BTC/USD', 'Bitcoin / US Dollar']] as const;
  assert.deepEqual(checkNames(pool.map(([symbol, name]) => ({ symbol, name })), entities), []);
  assert.deepEqual(checkNames(entities.names.map(n => ({ symbol: n.symbol, name: n.name })), entities), []);
});

test("another company's name, and a symbol nobody described, are found", () => {
  assert.deepEqual(checkNames([{ symbol: 'NVDA', name: 'Nova Data Inc.' }, { symbol: 'TGT', name: 'Target Hospitality Corp.' }, { symbol: 'ZZZZ', name: 'Alpha Example Inc.' }], entities),
    [{ symbol: 'NVDA', name: 'Nova Data Inc.', ours: 'Nvidia' }, { symbol: 'TGT', name: 'Target Hospitality Corp.', ours: 'Target' }, { symbol: 'ZZZZ', name: 'Alpha Example Inc.', ours: null }]);
  const shifted = entities.names.map((n, i) => ({ symbol: n.symbol, name: entities.names[(i + 1) % entities.names.length]!.name }));
  assert.equal(checkNames(shifted, entities).length, shifted.length);
});

test('a symbol that does not fit is set aside', () => {
  const row = { title: 'Nvidia raises its forecast', url: 'https://news.invalid/a', site: 'news.invalid', organisations: [], themes: [] };
  assert.equal(matchRow(row, entities)[0]?.state, 'counts');
  assert.deepEqual(matchRow(row, entities, new Set(['NVDA'])).map(m => [m.symbol, m.state, m.why]), [['NVDA', 'aside', 'its name in the pool does not fit']]);
});
