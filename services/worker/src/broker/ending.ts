// A proposal ends when the next evening run is due. Two hours before, the Owner hears once of all that still wait (APP-265). "Proposal alerts" switches it off.
import { utcMillis } from '@pentad/core/indicators';
import { london } from '../run/schedule.ts';
import { WAITING, isOld, type ProposalStatus } from './ledger.ts';
import { notify } from './notify.ts';
import type { Desk } from './state.ts';

const HOURS_BEFORE = 2;

export async function remind(desk: Desk, accountId: string): Promise<void> {
  const now = desk.now(), ends = desk.runTimeLondon, { date, time } = london(utcMillis(now));
  if (time >= ends || time < `${String(Number(ends.slice(0, 2)) - HOURS_BEFORE).padStart(2, '0')}${ends.slice(2)}`) return;
  const { results } = await desk.db.prepare(`SELECT p.symbol, p.side, p.created_at AS at, s.status FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id
    WHERE p.origin IS NULL AND p.account_id = ? AND p.mode = ? AND p.initial_status <> 'blocked' AND p.created_at >= ? ORDER BY p.symbol`).bind(accountId, desk.tradingMode, new Date(utcMillis(now) - 26 * 3_600_000).toISOString()).all<{ symbol: string; side: 'buy' | 'sell'; at: string; status: ProposalStatus }>();
  const waiting = results.filter(p => WAITING.includes(p.status) && !isOld(p.at, now, ends)), [first] = waiting;
  if (!first) return;
  const one = waiting.length === 1;
  await notify(desk.db, accountId, {
    kind: 'proposal_ending', category: 'trades', title: one ? `Proposal ends at ${ends} UK` : `${waiting.length} proposals end at ${ends} UK`, body: waiting.map(p => `${p.side === 'buy' ? 'Buy' : 'Sell'} ${p.symbol}`).join(', '),
    symbol: one ? first.symbol : null, link: '/proposals', key: `ending:${date}`,
  }, now);
}
