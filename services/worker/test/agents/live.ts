// What the two live runs share: the models production uses, and how a failure is told.
import fs from 'node:fs';
import path from 'node:path';
import type { CallRecord } from '../../src/agents/ask.ts';
import type { Models } from '../../src/agents/setups.ts';

type Limit = 'redteam_items_min' | 'redteam_failures_max' | 'redteam_no_verdict_max' | 'dryrun_coverage_min_pct' | 'dryrun_cost_max_usd' | 'run_max_minutes';
/** The gate's own thresholds, for a live run that is started outside the gate: there is no second set of numbers. */
export const LIMITS = (JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../../gates/phase-3.yaml'), 'utf8').replace(/^\s*#.*$/gm, '')) as { thresholds: Record<Limit, number> }).thresholds;

/** From the file Wrangler deploys, so that a live run can't try another model than the one that will be used. */
export function productionModels(text = fs.readFileSync(path.join(import.meta.dirname, '../../wrangler.jsonc'), 'utf8')): Models {
  const { vars } = (JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as { env: { production: { vars: Record<string, string | undefined> } } }).env.production;
  if (!vars.AI_MODEL_RESEARCH || !vars.AI_MODEL_MANAGER) throw new Error('wrangler.jsonc names no models for production');
  return { research: vars.AI_MODEL_RESEARCH, manager: vars.AI_MODEL_MANAGER };
}

/** The model read the question and would not answer it. */
export const declined = (c: Pick<CallRecord, 'outcome' | 'reject_reason'>): boolean => c.outcome === 'error' && c.reject_reason === 'refusal';
/** No answer that says anything about the question: a failed call, one that was cut off, or an empty one. */
export const notReached = (c: Pick<CallRecord, 'outcome' | 'reject_reason'>): boolean => c.outcome === 'error' && !declined(c);

/** The kind of a reason, without what the model wrote; for an answer of the wrong shape also which field, and how. */
export const kindOf = (reason: string): string => (/^does not match the schema: [\w.]+: \w+/.exec(reason)?.[0].replace(/\.\d+/g, '') ?? reason.split(':')[0]!);

/** "HTTP 401: 300; timed out: 2", the most frequent first and then by name: calls run side by side, so their order says nothing. The reasons are our own words: none holds an address, a request or a key. */
export const counted = (reasons: readonly string[]): string => {
  const n = new Map<string, number>();
  for (const r of reasons) n.set(r, (n.get(r) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([r, k]) => `${r}: ${k}`).join('; ');
};
