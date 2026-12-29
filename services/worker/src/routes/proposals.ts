import type { Context } from 'hono';
import { demoProposal, demoProposals } from '@pentad/shared/demo';
import type { Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';

/** Screen 15. */
export const proposals = (c: Context<{ Bindings: Env }>): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoProposals(c.env.TRADING_MODE)) : noDataYet(c));

/** Screens 16 and 17. */
export function proposal(c: Context<{ Bindings: Env }, '/api/proposals/:id'>): Response {
  if (c.env.DATA_SOURCE !== 'demo') return noDataYet(c);
  const found = demoProposal(c.env.TRADING_MODE, c.req.param('id'));
  return found ? c.json(found) : fail(c, 404, 'not_found', 'There is no such proposal.');
}
