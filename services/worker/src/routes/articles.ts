// Screen 77: an article of the newsroom (docs/37-newsroom.md). On the sample it is one of the sample's. There is nothing here to change or to write one.
import { demoArticle } from '@pentad/shared/demo';
import type { Context } from 'hono';
import type { Env } from '../env.ts';
import { readArticle } from '../intel/newsroom/read.ts';
import { fail } from '../respond.ts';

export async function article(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { env } = c, id = c.req.param('id')!, body = env.DATA_SOURCE === 'demo' ? demoArticle(env.TRADING_MODE, id) : await readArticle(env, id, new Date().toISOString());
  return body ? c.json(body) : fail(c, 404, 'not_found', 'There is no such article.');
}
