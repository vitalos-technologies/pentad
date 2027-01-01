// What a live evening sends to Anthropic, looked at on the wire (docs/31-agents.md section 2). Every price, story and name here is invented and marked.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import type { Broker } from '../../src/broker/broker.ts';
import { agentDeps } from '../../src/agents/deps.ts';
import { fakeModel, readSheet } from '../../src/agents/fake-model.ts';
import { managerStep } from '../../src/agents/manager.ts';
import { anthropicModel, type ModelRequest } from '../../src/agents/model.ts';
import { researchStep, sheetsStep } from '../../src/agents/research.ts';
import { agentSetups } from '../../src/agents/setups.ts';
import { candidatesStep } from '../../src/pipeline/candidates.ts';
import type { Run } from '../../src/pipeline/run.ts';
import { technicalsStep } from '../../src/pipeline/technicals.ts';
import { filingsRead, makeEnv, newsRead } from '../helpers.ts';

const { DB } = env, READ = '2026-12-31T21:16:00.000Z', DAY = 86_400_000;
const put = (table: string, row: Record<string, unknown>): D1PreparedStatement =>
  DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row));

/** Three shares, one of them held, and a coin, each with prices of more than a year, eight stories of these days and an opinion on news from the evening before. */
async function evening(tag: string): Promise<{ run: Run; held: string; prices: string[] }> {
  const run: Run = { runId: tag, accountId: tag, londonDate: '2026-12-31', asOf: '2026-12-31T21:20:00.000Z', usSession: '2026-12-31', coinSession: '2026-12-30', universeVersion: tag }, prices: string[] = [];
  await DB.batch([put('accounts', { id: tag, owner_email: `${tag}@example.invalid`, created_at: READ }), ...([['', '2026-12-31'], ['-before', '2026-12-30']] as const).map(([k, day]) =>
    put('runs', { id: `${tag}${k}`, account_id: tag, london_date: day, us_session_date: day, universe_version: tag, rules_hash: 'h', prompt_version: 'v3', created_at: READ }))]);
  for (const [n, symbol] of [`${tag}A`, `${tag}B`, `${tag}H`, `${tag}C/USD`].entries()) {
    const coin = symbol.includes('/'), rows: D1PreparedStatement[] = [put('universe_members', { id: symbol, universe_version: tag, symbol, name: 'MARKNAME Inc', asset_class: coin ? 'crypto' : 'us_equity', grp: coin ? 'crypto' : 'us', rank: n + 1, qty_step: '0.001', name_source: 'alpaca', valid_from: '2026-01-01' })];
    for (let k = 0; k < 420; k++) {
      const day = new Date(Date.parse(coin ? '2026-12-30' : '2026-12-31') - k * DAY), p = (731.4713 + n * 100 - k * 0.3719).toFixed(4);
      if (!coin && [0, 6].includes(day.getUTCDay())) continue;
      prices.push(p);
      rows.push(put('bars_daily', { symbol, session_date: day.toISOString().slice(0, 10), open: p, high: p, low: p, close: p, volume: '918273', price_source: coin ? 'alpaca_us' : 'sip', fetched_at: READ }));
    }
    for (let k = 0; k < 8; k++) {
      const id = `${symbol}${k}`, at = `2026-12-3${k % 2}T1${k}:00:00.000Z`;
      rows.push(put('news_items', { id, provider: 'alpaca', provider_id: id, headline: `MARKHEAD ${k} wins a big order`, summary: 'MARKSUMMARY rose', source: 'Benzinga', author: 'MARKAUTHOR', url: 'https://marknews.example', published_at: at, headline_key: id, fetched_at: at }), put('news_symbols', { news_id: id, symbol }));
    }
    if (!coin) for (const [value, year] of [['1240000000', '2026'], ['1000000000', '2025']]) rows.push(put('company_facts', { id: `${symbol}${year}`, symbol, fact_key: 'revenue', taxonomy: 'us-gaap', tag: 'Revenues', unit: 'USD', value, period_start: `${year}-07-01`, period_end: `${year}-09-30`, form: '10-Q', filed_at: '2026-11-01', fetched_at: READ }));
    rows.push(put('agent_calls', { id: `${symbol}-before`, run_id: `${tag}-before`, symbol, agent: 'sentiment', model: 'claude-haiku-5-5', prompt_version: 'v3', sheet_hash: 'h', outcome: 'ok', created_at: READ }),
      put('verdicts', { id: `${symbol}-before`, run_id: `${tag}-before`, symbol, check_name: 'sentiment', signal: '+', label: '88% bullish', bullish_pct: 88, text: 'MARKBEFORE', short_reason: 'MARKBEFORE', agent_call_id: `${symbol}-before`, created_at: READ }));
    for (let k = 0; k < rows.length; k += 50) await DB.batch(rows.slice(k, k + 50));
    if (!coin) await filingsRead(DB, symbol, '2026-12-31T21:17:00.000Z', {});
  }
  return { run, held: `${tag}H`, prices };
}

test.each([['WNO', false], ['WYES', true]] as const)("%s: of Alpaca's only figures worked out from its prices leave, and no price, story or name, also should news be switched on (%s)", async (tag, news) => {
  const { run, held, prices } = await evening(tag), live = makeEnv({ DATA_SOURCE: 'live', ANTHROPIC_API_KEY: 'k', AI_MODEL_RESEARCH: 'claude-haiku-5-5', AI_MODEL_MANAGER: 'claude-sonnet-5-6' });
  const sent: string[] = [], users: string[] = [];
  const wire = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const raw = init!.body as string, q = JSON.parse(raw) as { model: string; max_tokens: number; messages: { content: string }[] }, user = q.messages[0]!.content;
    sent.push(`${url instanceof Request ? url.url : url.toString()} ${raw}`);
    users.push(user);
    const text = q.max_tokens > 5000 ? (await fakeModel()({ user, maxTokens: q.max_tokens, schema: agentSetups(deps.models).manager.schema } as ModelRequest)).text : JSON.stringify({ score: 8, facts: ['F1'], confidence: 'high' });
    return Response.json({ id: 'm', type: 'message', role: 'assistant', model: q.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text }] });
  }) as typeof fetch;
  const deps = { ...agentDeps(live), model: anthropicModel('k', wire), newsIsUsed: news };
  const broker = {
    account: async () => ({ equityCents: 10_242_000n, cashCents: 9_030_887n }), positions: async () => [{ symbol: held, qty: 13_000_000_000n, valueCents: 1_211_113n }], openOrders: async () => [], asset: async (symbol: string) => ({ symbol, tradable: true }),
  } as unknown as Broker;
  await newsRead(DB, run.runId);
  await technicalsStep(live, run, [held]);
  await sheetsStep(live, run, [held], news);
  await researchStep(live, run, [held], deps);
  await candidatesStep(live, run, broker);
  expect(await managerStep(live, run, broker, () => deps)).toMatchObject({ whole: true });

  // Three companies for Fundamentals and the manager once. Nobody is asked about news.
  expect(users).toHaveLength(4);
  const table = readSheet(users.at(-1)!) as { names: { symbol: string; eligible: boolean }[] };
  expect(table.names.map(n => [n.symbol, n.eligible]).sort()).toEqual([[`${tag}A`, true], [`${tag}B`, true], [held, false]]);
  const all = sent.join('\n'), averages = (await DB.prepare("SELECT avg_200d AS a FROM verdicts WHERE run_id = ? AND check_name = 'technicals'").bind(run.runId).all<{ a: string }>()).results.map(r => r.a);
  expect(averages).toHaveLength(4);
  expect([...prices, ...averages].flatMap(p => [p, Number(p).toFixed(2), Number(p).toFixed(1)]).filter(p => all.includes(p))).toEqual([]);
  expect(all).not.toMatch(/MARK|Benzinga|marknews|918273|88%/);
  // What may go did go, or this would prove nothing.
  expect(all).toMatch(/\d+% above a rising 200-day average/);
  expect(all).toContain('$1.24 billion');
});
