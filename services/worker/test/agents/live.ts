// What the two live runs share: the models production uses, and how a failure is told.
import fs from 'node:fs';
import path from 'node:path';
import type { CallRecord } from '../../src/agents/ask.ts';
import type { Models } from '../../src/agents/setups.ts';

/** From the file Wrangler deploys, so that a live run can't try another model than the one that will be used. */
export function productionModels(text = fs.readFileSync(path.join(import.meta.dirname, '../../wrangler.jsonc'), 'utf8')): Models {
  const { vars } = (JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as { env: { production: { vars: Record<string, string | undefined> } } }).env.production;
  if (!vars.AI_MODEL_RESEARCH || !vars.AI_MODEL_MANAGER) throw new Error('wrangler.jsonc names no models for production');
  return { research: vars.AI_MODEL_RESEARCH, manager: vars.AI_MODEL_MANAGER };
}

/** The model answered and gave nothing to use: it declined, or ran out of room. Anything else means it was not reached. */
const ITS_OWN = new Set(['refusal', 'max_tokens', 'empty answer', 'schema_enforcement_failed']);
export const notReached = (c: Pick<CallRecord, 'outcome' | 'reject_reason'>): boolean => c.outcome === 'error' && !ITS_OWN.has(c.reject_reason ?? '');

/** "HTTP 401: 300; timed out: 2". The reasons are our own words: none holds an address, a request or a key. */
export const counted = (reasons: readonly string[]): string => {
  const n = new Map<string, number>();
  for (const r of reasons) n.set(r, (n.get(r) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([r, k]) => `${r}: ${k}`).join('; ');
};
