// INT-010 and INT-012, the data's side: the register names every source the engine asks, and says of each what its terms were read to allow.
import { expect, test } from 'vitest';
import register from '../../../../config/intel-sources.json';
import settings from '../../../../config/intelligence.json';
import { FRED } from '../../../../packages/shared/credits.ts';
import { mayGoToTheModel } from '../../src/agents/sources.ts';
import { lookJobs } from '../../src/intel/look.ts';
import { jobsOf } from '../../src/intel/run.ts';

const byId = new Map(register.sources.map(s => [s.id, s]));
/** The name an office has among the providers, where the register calls it by what it gives. The official bodies have a register of their own (INT-071). */
const CALLED: Record<string, string> = { alternative: 'fear_greed' };

test('every source the engine asks is in the register, with what it may be used for and the day its terms were read', () => {
  expect(byId.size).toBe(register.sources.length);
  const own = new Set(lookJobs().map(j => j.source)), asked = [...jobsOf().map(j => j.source).filter(s => !own.has(s) && !s.startsWith('notices:')), ...Object.keys(settings.providers).filter(p => p !== 'notices').map(p => CALLED[p] ?? p)];
  // The outlets' feeds are the News page's alone, and their own register says more of each (news-outlets.test.ts, CMP-015). The engine never asks them.
  expect(asked.filter(id => !byId.has(id))).toEqual(['feeds']);
  expect([...jobsOf(), ...lookJobs()].map(j => j.source)).not.toContain('feeds');
  for (const s of register.sources) {
    expect(Object.keys(s), s.id).toEqual(['id', 'name', 'url', 'uses', 'stored', 'ai', 'kept', 'credit', 'terms_read_on']);
    expect(s.url, s.id).toMatch(/^https:\/\//);
    expect(['yes', 'figures', 'no'], s.id).toContain(s.ai);
    expect(s.terms_read_on, s.id).toMatch(/^2026-12-\d\d$/);
    for (const words of [s.name, s.uses, s.stored, s.kept]) expect(words.length, s.id).toBeGreaterThan(3);
  }
});

test("Alpaca's news and FRED's days are never for the analyst, and of GDELT only what code worked out", () => {
  expect(register.sources.filter(s => s.ai !== 'yes').map(s => [s.id, s.ai])).toEqual([['gdelt', 'figures'], ['fred', 'no'], ['alpaca_prices', 'figures'], ['alpaca_news', 'no']]);
});

test("the evening's list and this one say the same of Alpaca, Finnhub and FRED: who changes one decides about the other as well", () => {
  const evening: ReadonlySet<string> = mayGoToTheModel('live'), engine = (id: string): boolean => (byId.get(id)?.ai ?? 'no') !== 'no';
  const both = { "Alpaca's prices": [evening.has('alpaca'), engine('alpaca_prices')], "Alpaca's news": [evening.has('news:alpaca'), engine('alpaca_news')], Finnhub: [evening.has('finnhub'), engine('finnhub')], FRED: [evening.has('fred'), engine('fred')] };
  expect(both).toEqual({ "Alpaca's prices": [true, true], "Alpaca's news": [false, false], Finnhub: [false, false], FRED: [false, false] });
});

test('each source that asks for a credit has it, in its own words where it gives them', () => {
  const credit = (id: string): string => byId.get(id)?.credit ?? '';
  expect(credit('gdelt')).toContain('The GDELT Project');
  expect(byId.get('gdelt')?.url).toBe('https://www.gdeltproject.org/');
  expect(credit('fear_greed')).toContain('Alternative.me');
  expect(credit('fred')).toBe(FRED.text);
  expect(credit('bls')).toContain('BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.');
  expect(credit('bea')).toBe('Source: U.S. Bureau of Economic Analysis');
  expect(credit('fed')).toContain('Federal Reserve');
});
