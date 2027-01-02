// Screens 68 to 75 and Intelligence's part of the alert settings (docs/36-intelligence.md). On the sample they give the sample, and on real
// data what intel/answers.ts reads. The one change writes which alerts come: nothing here goes near an order, a limit or the switch.
import { Hono, type Context } from 'hono';
import { demoAssetIntelligence, demoIntelAlerts, demoIntelCrypto, demoIntelFeed, demoIntelFindings, demoIntelReport, demoIntelScorecard, demoIntelSectors, demoIntelSources, demoIntelligence, demoSaveIntelAlerts, type Mode } from '@pentad/shared/demo';
import { FeedCursor, IntelAlertChange, type IntelSources } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import * as answers from '../intel/answers.ts';
import { headlineSources } from '../news/standing.ts';
import { officesNow } from '../intel/official/read.ts';
import { fail, noDataYet } from '../respond.ts';
import { ensureAccount } from '../storage/account.ts';
import { hasAny } from '../storage/names.ts';

type C = Context<{ Bindings: Env }>;
/** One answer: the sample's, or the one from the stored rows. Null from either is `none`; before there is a universe or anything read, there is no data yet. */
async function answer(c: C, sample: (mode: Mode) => object | null, real: (env: Env, account: string, now: string) => Promise<object | null | undefined>, none?: () => Response): Promise<Response> {
  const { env } = c, body = env.DATA_SOURCE === 'demo' ? sample(env.TRADING_MODE) : await hasAny(env.DB) ? await real(env, await ensureAccount(env), new Date().toISOString()) : undefined;
  return body ? c.json(body) : body === null && none ? none() : noDataYet(c);
}
const plain = (sample: (mode: Mode) => object, real: (env: Env, account: string, now: string) => Promise<object | null | undefined>) => (c: C): Promise<Response> => answer(c, sample, real);

export const intelligence = new Hono<{ Bindings: Env }>()
  .get('/', plain(demoIntelligence, answers.readIntelligence))
  .get('/feed', async c => {
    const before = c.req.query('before'), bad = (): Response => fail(c, 400, 'bad_page', 'There is no such page.');
    if (before !== undefined && !FeedCursor.safeParse(before).success) return bad();
    return answer(c, mode => demoIntelFeed(mode, before), (env, account, now) => answers.readFeed(env, account, { before }, now), bad);
  })
  .get('/assets/:symbol', c => {
    const symbol = c.req.param('symbol');
    return answer(c, mode => demoAssetIntelligence(mode, symbol), (env, account, now) => answers.readAsset(env, account, { symbol }, now), () => fail(c, 404, 'not_in_universe', 'Pentad does not cover this stock or coin.'));
  })
  .get('/sectors', plain(demoIntelSectors, answers.readSectors))
  .get('/crypto', plain(demoIntelCrypto, answers.readCrypto))
  .get('/findings', plain(demoIntelFindings, answers.readFindings))
  .get('/sources', plain(demoIntelSources, async (env, account, now): Promise<IntelSources> => { const [sources, headlines, offices] = await Promise.all([answers.readSources(env, account, now), headlineSources(env), officesNow(env.DB, now)]); return { ...sources, headlines: [...headlines, ...offices] }; }))
  .get('/scorecard', plain(demoIntelScorecard, answers.readScorecard))
  .get('/reports/:id', c => {
    const id = c.req.param('id');
    return answer(c, mode => demoIntelReport(mode, id), (env, account, now) => answers.readReport(env, account, { id }, now), () => fail(c, 404, 'not_found', 'There is no such report.'));
  })
  .get('/alerts', plain(demoIntelAlerts, answers.readAlerts))
  .put('/alerts', async c => {
    const change = IntelAlertChange.safeParse(await c.req.json().catch(() => null)), { env } = c;
    if (!change.success) return fail(c, 400, 'bad_change', 'That change was not understood. Nothing was changed.');
    if (env.DATA_SOURCE === 'demo') return c.json(demoSaveIntelAlerts(env.TRADING_MODE, change.data));
    const saved = await hasAny(env.DB) ? await answers.saveAlerts(env, await ensureAccount(env), change.data, new Date().toISOString()) : null;
    return saved ? c.json(saved) : fail(c, 503, 'no_data_yet', 'There is no real data yet. Nothing was changed.');
  });
