// The research steps as the evening run takes them: enough for the largest universe, nobody left out in silence, and no
// question and no fake answer on live data without a key.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import trading from '../../../../config/trading.json';
import { NEWS_NOT_USED, newsWasNoCheck } from '../../src/agents/outlets.ts';
import { BATCH } from '../../src/agents/research.ts';
import { RESEARCH_STEPS, researchSteps } from '../../src/agents/steps.ts';
import type { Run } from '../../src/pipeline/run.ts';
import { makeEnv } from '../helpers.ts';

const { UNIVERSE_US, UNIVERSE_GLOBAL, UNIVERSE_CRYPTO } = trading.universe;
const names = async (version: string, count: number): Promise<Run> => {
  await env.DB.batch(Array.from({ length: count }, (_, i) => env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, name_source, valid_from) VALUES (?1, ?2, ?3, ?3, 'us_equity', 'us', 1, '0.001', 'symbol', '2118-01-01')").bind(`${version}-${i}`, version, `${version.toUpperCase()}${String.fromCharCode(65 + i)}`)));
  await env.DB.prepare("INSERT INTO runs (id, account_id, london_date, kind, universe_version, rules_hash, prompt_version, created_at) VALUES (?1, ?1, '2118-06-10', 'daily', ?1, 'r', 'v1', '2118-06-10T21:20:00.000Z')").bind(version).run();
  return { runId: version, accountId: version, londonDate: '2118-06-10', asOf: '2118-06-10T21:20:00.000Z', usSession: '2118-06-10', coinSession: '2118-06-10', universeVersion: version };
};

test('there are steps for the largest universe the settings allow, each with its own name', () => {
  const steps = researchSteps(makeEnv({ APP_ENV: 'preview', DATA_SOURCE: 'recorded' }));
  expect(steps.map(s => s.name)).toEqual(['sheets', ...Array.from({ length: RESEARCH_STEPS }, (_, k) => `research ${k + 1}`), 'research result']);
  expect(RESEARCH_STEPS * BATCH).toBeGreaterThanOrEqual(UNIVERSE_US + UNIVERSE_GLOBAL + UNIVERSE_CRYPTO);
});

test('names that no step reached are counted in the result, and the run is not whole', async () => {
  const run = await names('sa', BATCH + 2), steps = researchSteps(makeEnv({ APP_ENV: 'preview', DATA_SOURCE: 'recorded' }));
  await steps[0]!.work(run, []);
  expect(await steps.at(-2)!.work(run, [])).toMatchObject({ items: 2 * BATCH, dropped: 0 });
  expect(await steps.at(-1)!.work(run, [])).toMatchObject({ items: 2 * BATCH, dropped: 4, note: `${2 * BATCH} of ${2 * BATCH + 4} researched; 2 names were not reached`, whole: false });
  await steps.at(-2)!.work(run, []);
  expect(await steps.at(-1)!.work(run, [])).toMatchObject({ items: 2 * BATCH + 4, dropped: 0, whole: true });
});

test('the setting about news reaches the evening: the sheets, and what is asked (ADR-023)', async () => {
  const run = await names('sc', 1), steps = researchSteps(makeEnv({ APP_ENV: 'preview', DATA_SOURCE: 'recorded' })), off = trading.news.WITHOUT_NEWS;
  expect(newsWasNoCheck((await steps[0]!.work(run, [])).note)).toBe(off);
  await steps[1]!.work(run, []);
  expect(await env.DB.prepare("SELECT text FROM verdicts WHERE run_id = 'sc' AND check_name = 'sentiment'").first('text')).toBe(off ? NEWS_NOT_USED : null);
});

test('live data without a key: one step that says so, and no verdict', async () => {
  const run = await names('sb', 3), steps = researchSteps(makeEnv({ DATA_SOURCE: 'live', ANTHROPIC_API_KEY: '' }));
  expect(steps.map(s => s.name)).toEqual(['sheets', 'research']);
  await steps[0]!.work(run, []);
  expect(await steps[1]!.work(run, [])).toEqual({ items: 0, dropped: 3, costMicroUsd: 0, note: 'nobody was asked: there is no key for the model', lasting: 'Research is not done: there is no key for the model.', whole: false });
  expect(await env.DB.prepare("SELECT (SELECT COUNT(*) FROM verdicts WHERE run_id = 'sb') + (SELECT COUNT(*) FROM agent_calls WHERE run_id = 'sb') AS n").first('n')).toBe(0);
});
