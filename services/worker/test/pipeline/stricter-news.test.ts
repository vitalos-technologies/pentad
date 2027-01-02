// ADR-022: what the stricter count of a burst would have changed, from stored labels alone. Each figure is worked out by hand.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { tradingRules } from '@pentad/core/rules';
import config from '../../../../config/trading.json';
import { labelsKey } from '../../src/agents/research.ts';
import { stricterNews, stricterWords } from '../../src/pipeline/stricter-news.ts';

const db = env.DB, ME = 'burst', rules = tradingRules(config).signals;
const add = (table: string, row: Record<string, string | number | null>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const id = (day: string): string => `daily-${ME}-${day}`;
const evening = (day: string, account = ME, kind = 'daily', rules = 'h'): Promise<unknown> => add('runs', { id: kind !== 'daily' ? kind : account === ME ? id(day) : `daily-${account}-${day}`, account_id: account, london_date: day, universe_version: 'v', rules_hash: rules, prompt_version: 'p', kind, created_at: `${day}T21:15:00Z` });
type Told = [label: 'bullish' | 'bearish' | 'neutral', at: string][];
/** Four good stories in two bursts and two bad ones: 4 of 6 as the rule counts, 2 of 4 with one story a burst. */
const BURSTS: Told = [['bullish', '27T10:00'], ['bullish', '27T10:05'], ['bearish', '27T15:00'], ['bullish', '28T10:00'], ['bullish', '28T10:05'], ['bearish', '28T20:00']];
/** Four good ones far apart: 4 of 4 both ways. */
const APART: Told = [['bullish', '25T10:00'], ['bullish', '26T10:00'], ['bullish', '27T10:00'], ['bullish', '28T10:00']];

/** Four bad ones: never a "+". */
const BAD: Told = APART.map(([, at]) => ['bearish', at]);

interface Over { signal?: string; side?: 'buy' | 'sell'; run?: string; agree?: number; eligible?: number; proposed?: 'awaiting_approval' | 'blocked'; from?: string; labels?: 'none' | 'of another sheet'; account?: string }
async function name(day: string, symbol: string, told: Told, { signal = '+', side = 'buy', run: own, agree = 2, eligible = 1, proposed, from, labels, account = ME }: Over = {}): Promise<void> {
  const run = own ?? (account === ME ? id(day) : `daily-${account}-${day}`), verdict = `${run}:${symbol}:sentiment`, call = `${verdict}:${from ? 'again' : '1'}`;
  await add('verdicts', { id: verdict, run_id: run, symbol, check_name: 'sentiment', signal, label: 'x', reused_from: from ? `${id(from)}:${symbol}:sentiment` : null, agent_call_id: call, created_at: 't' });
  await add('candidates', { id: `${run}:${symbol}`, run_id: run, symbol, agree, eligible, score: 1, shortlisted: 1, created_at: 't' });
  if (proposed) await add('proposals', { id: `${run}:${symbol}:p`, run_id: run, account_id: account, call_id: 'c', symbol, side, qty: '1', order_type: 'limit', limit_price: '1', reference_price: '1', initial_status: proposed, mode: 'dry', created_at: 't' });
  if (from) return; // its labels and its sheet are those of the evening that made it
  const key = `sheets/${run}/${symbol}.json`;
  await add('fact_sheets', { id: verdict, run_id: run, symbol, agent: 'sentiment', as_of: 't', sheet_hash: `hash-${symbol}`, item_count: told.length, r2_key: key, created_at: 't' });
  await env.RAW.put(key, JSON.stringify({ symbol, items: told.map(([, at], k) => ({ id: `n${k}`, published: `2026-12-${at}:00.000Z` })) }));
  if (labels !== 'none') await env.RAW.put(labelsKey({ londonDate: day, runId: run }, symbol, call), JSON.stringify({ sheet_hash: labels ? 'other' : `hash-${symbol}`, rules, labels: told.map(([label], k) => ({ id: `n${k}`, label })) }));
}

test('which "+" would have gone, which names could then not be bought, and what cannot be told', async () => {
  expect(rules).toMatchObject({ burstHours: 3, burstMax: 2, minSided: 4 }); // the figures below are worked out with these
  for (const day of ['2026-12-28', '2026-12-29']) await evening(day);
  await evening('2026-12-28', 'someone-else');
  await name('2026-12-28', 'GONE', BURSTS, { proposed: 'awaiting_approval' });
  await name('2026-12-28', 'STAYS', APART, { proposed: 'awaiting_approval' });
  await name('2026-12-28', 'THREE', BURSTS, { agree: 3 }); // two other checks agree, so it could be bought all the same
  await name('2026-12-28', 'BARRED', BURSTS, { eligible: 0 }); // it could not be bought anyway
  await name('2026-12-28', 'HALTED', BURSTS, { proposed: 'blocked' });
  await name('2026-12-28', 'EVEN', BURSTS, { signal: '=' }); // no "+", so nothing to lose
  await name('2026-12-28', 'LOST', BURSTS, { labels: 'none' });
  await name('2026-12-28', 'MIXED', BURSTS, { labels: 'of another sheet' });
  await name('2026-12-28', 'NEVER', BAD); // the labels there do not give the "+" that was stored
  await name('2026-12-28', 'SOLD', BURSTS, { proposed: 'awaiting_approval', side: 'sell' }); // proposed, but not as a buy
  await evening('2026-12-28', ME, 'replay');
  await name('2026-12-28', 'PAST', BURSTS, { run: 'replay' }); // of a run that was no evening
  await name('2026-12-28', 'THEIRS', BURSTS, { account: 'someone-else' });
  await name('2026-12-29', 'GONE', BURSTS, { from: '2026-12-28' }); // the same verdict, used again
  await evening('2026-12-27', ME, 'daily', 'other');
  await name('2026-12-27', 'OTHER', BURSTS, { proposed: 'awaiting_approval' }); // under other settings than the evening that asks
  const got = await stricterNews(env, { accountId: ME, runId: id('2026-12-29') });
  expect(got).toEqual({ plus: 10, unknown: 3, gone: 6, lost: [{ day: '2026-12-28', symbol: 'GONE', proposed: true }, { day: '2026-12-28', symbol: 'HALTED', proposed: false }, { day: '2026-12-28', symbol: 'SOLD', proposed: false }, { day: '2026-12-29', symbol: 'GONE', proposed: false }] });
  const text = stricterWords(got).join('\n');
  for (const says of ['"+" of Sentiment on all evenings: 10. With the stricter count 6 of them would have gone.', 'could then not have been: 4. Proposed as a buy and passed by the limits: 1 of them.', '3 could not be counted again', '- 2026-12-28: GONE, proposed that evening', '- 2026-12-28: HALTED\n', 'cannot be known without asking it again']) expect(text).toContain(says);
});

test('no evening yet: nothing to say, and no figure is made up', async () => {
  const got = await stricterNews(env, { accountId: 'nobody', runId: 'none' });
  expect(got).toEqual({ plus: 0, unknown: 0, gone: 0, lost: [] });
  expect(stricterWords(got).join()).not.toMatch(/undefined|NaN|null/);
});
