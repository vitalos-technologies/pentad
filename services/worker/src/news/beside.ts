// What Pentad has itself of the stocks that the news page's stories name (APP-305): how far each has moved today and the engine's own reading of it. Both are read
// as they are stored, or remembered from a screen that asked; nobody is asked for them here. They are of the stock and never of a headline.
import type { News, NewsItem } from '@pentad/shared/schemas';
import settings from '../../../../config/intelligence.json';
import { WAITING, type ProposalStatus } from '../broker/ledger.ts';
import { HOUR, back, readingsAt } from '../intel/answer-rows.ts';
import { creditsOf } from '../intel/source-states.ts';
import { newYorkClock } from '../providers/zones.ts';
import { knownOf, quoteOf } from '../routes/quotes.ts';
import { WAITS, lastCloses, statusNow, stillOpen } from '../routes/rows.ts';
import { splitsAsOf } from '../storage/splits.ts';

/** The stocks with a proposal that waits for the Owner. */
export async function waitingNames(db: D1Database, account: string, mode: string, now: string): Promise<string[]> {
  const { results } = await db.prepare(`SELECT p.symbol, p.initial_status AS initial, p.created_at AS madeAt, s.status, s.since FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.origin IS NULL AND p.account_id = ?1 AND p.mode = ?2 AND p.created_at >= ?3 AND s.status IN ${WAITS}`)
    .bind(account, mode, stillOpen(now)).all<{ symbol: string; initial: ProposalStatus; madeAt: string; status: ProposalStatus; since: string }>();
  return results.filter(p => WAITING.includes(statusNow(p, now))).map(p => p.symbol);
}

/** Writes them beside the stories, which stand in the page's order. `rows`: those with room for a reading, which is said once for each stock, beside a story about it alone. The credit is for the readings. */
export async function beside(db: D1Database, rows: readonly NewsItem[], lines: readonly NewsItem[], now: string): Promise<News['credit']> {
  const all = [...rows, ...lines], symbols = [...new Set(all.flatMap(s => s.names.map(n => n.symbol)))];
  if (!symbols.length) return null;
  const [closes, splits, { results }] = await Promise.all([lastCloses(db, symbols, now), splitsAsOf(db, symbols, now), readingsAt(db, symbols, ['overall'], now).all<{ subject: string; value: number | null; at: string }>()]);
  const known = knownOf(symbols), newYork = newYorkClock(Date.parse(now)).slice(0, 10), oldest = Date.parse(back(now, settings.freshness_hours.ageing * HOUR));
  const moves = new Map(symbols.map(s => { const q = quoteOf(s, closes.get(s), known.get(s), splits); return [s, q.priced_on === (s.includes('/') ? now.slice(0, 10) : newYork) ? q.change_bps : null]; }));
  for (const s of all) s.names = s.names.map(n => ({ ...n, change_bps: moves.get(n.symbol) ?? null }));
  const readings = new Map(results.flatMap(r => (r.value !== null && Date.parse(r.at) >= oldest ? [[r.subject, { value: r.value, at: new Date(r.at).toISOString() }] as const] : [])));
  for (const s of rows) if (s.names.length === 1) { const { symbol } = s.names[0]!; s.reading = readings.get(symbol) ?? null; readings.delete(symbol); }
  return rows.some(s => s.reading) ? creditsOf(['gdelt'])[0] ?? null : null;
}
