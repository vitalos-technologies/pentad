// How the practice evenings would have looked with one story of a burst counted on each side in place of two (ADR-022): how many "+" of
// Sentiment would have gone, and which names could then not have been bought. Worked out again from the labels that were stored, with
// no model call. What the manager would have chosen from another shortlist nobody can know without asking it, so that is not said.
import config from '../../../../config/trading.json';
import { tradingRules } from '@pentad/core/rules';
import { sentimentSignal, type NewsLabel, type SignalRules } from '@pentad/core/signals';
import { labelsKey } from '../agents/research.ts';
import type { FactSheet } from '../agents/sheet.ts';
import type { Env } from '../env.ts';
import { ITS_KIND } from './practice-report.ts';
import type { Run } from './run.ts';

const { minPluses } = tradingRules(config).candidates;
/** The other count. */
export const STRICTER = 1;
/** Files read side by side. */
const AT_ONCE = 6;

interface Plus { day: string; symbol: string; eligible: number | null; agree: number | null; proposed: number; run: string | null; made: string | null; call: string | null; sheet: string | null; hash: string | null }
interface Kept { sheet_hash: string; rules: SignalRules; labels: { id: string; label: NewsLabel }[] }
export interface StricterNews {
  /** Every "+" of Sentiment on the evenings. */ plus: number;
  /** Those whose labels or sheet are not there, or do not give the "+" that was stored: nothing is said of them. */ unknown: number;
  gone: number;
  /** Names that could be bought and then could not. `proposed`: it was proposed as a buy, and the limits passed it. */ lost: { day: string; symbol: string; proposed: boolean }[];
}

/** Whether the "+" would still stand; null when it cannot be told. */
async function stands(raw: Env['RAW'], p: Plus): Promise<boolean | null> {
  if (p.run === null || p.made === null || p.call === null || p.sheet === null) return null;
  const [labels, sheet] = await Promise.all([raw.get(labelsKey({ londonDate: p.made, runId: p.run }, p.symbol, p.call)), raw.get(p.sheet)]);
  if (!labels || !sheet) return null;
  const kept = await labels.json<Kept>(), times = new Map((await sheet.json<FactSheet>()).items.flatMap(i => ('published' in i ? [[i.id, Date.parse(i.published)] as const] : [])));
  const stories = kept.labels.map(l => ({ label: l.label, at: times.get(l.id) ?? NaN }));
  if (kept.sheet_hash !== p.hash || stories.some(s => Number.isNaN(s.at)) || sentimentSignal(stories, kept.rules).signal !== '+') return null;
  return sentimentSignal(stories, { ...kept.rules, burstMax: STRICTER }).signal === '+';
}

export async function stricterNews({ DB, RAW }: Pick<Env, 'DB' | 'RAW'>, run: Pick<Run, 'accountId' | 'runId'>): Promise<StricterNews> {
  // A verdict that was used again has its labels and its sheet under the evening that made it.
  const { results: all } = await DB.prepare(`SELECT r.london_date AS day, v.symbol, c.eligible, c.agree, s.run_id AS run, m.london_date AS made, s.agent_call_id AS call, f.r2_key AS sheet, f.sheet_hash AS hash,
      EXISTS (SELECT 1 FROM proposals p WHERE p.run_id = v.run_id AND p.symbol = v.symbol AND p.side = 'buy' AND p.initial_status <> 'blocked') AS proposed
    FROM verdicts v JOIN runs r ON r.id = v.run_id LEFT JOIN candidates c ON c.run_id = v.run_id AND c.symbol = v.symbol LEFT JOIN verdicts s ON s.id = COALESCE(v.reused_from, v.id)
      LEFT JOIN runs m ON m.id = s.run_id LEFT JOIN fact_sheets f ON f.run_id = s.run_id AND f.symbol = s.symbol AND f.agent = 'sentiment'
    WHERE r.id IN (${ITS_KIND}) AND v.check_name = 'sentiment' AND v.signal = '+' ORDER BY r.london_date, v.symbol`).bind(run.accountId, run.runId).all<Plus>();
  const out: StricterNews = { plus: all.length, unknown: 0, gone: 0, lost: [] };
  for (let k = 0; k < all.length; k += AT_ONCE) {
    const some = all.slice(k, k + AT_ONCE);
    for (const [i, still] of (await Promise.all(some.map(p => stands(RAW, p).catch(() => null)))).entries()) {
      const p = some[i]!;
      if (still === null) out.unknown++;
      if (still !== false) continue;
      out.gone++;
      if (p.eligible === 1 && p.agree! - 1 < minPluses) out.lost.push({ day: p.day, symbol: p.symbol, proposed: p.proposed === 1 });
    }
  }
  return out;
}

/** In the report's words. */
export function stricterWords(s: StricterNews): string[] {
  if (!s.plus) return ['No name had good news that counted on these evenings, so there is nothing to compare.', ''];
  const proposed = s.lost.filter(l => l.proposed).length;
  return [
    `Stories within some hours are often one event. The rule counts at most ${tradingRules(config).signals.burstMax} of them on each side; this is the same evenings with ${STRICTER}, from the labels that were stored.`, '',
    `- "+" of Sentiment on all evenings: ${s.plus}. With the stricter count ${s.gone} of them would have gone.`,
    `- A name that could be bought could then not have been: ${s.lost.length}.${s.lost.length ? ` Proposed as a buy and passed by the limits: ${proposed} of them.` : ''}`,
    ...(s.unknown ? [`- ${s.unknown} could not be counted again: their labels are not stored, could not be read or do not fit. They are in none of these figures but the first.`] : []),
    ...s.lost.map(l => `- ${l.day}: ${l.symbol}${l.proposed ? ', proposed that evening' : ''}`), '',
    'What the manager would have chosen instead cannot be known without asking it again.', '',
  ];
}
