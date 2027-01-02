// What is held, for screens 03 and 04: from one read of the broker, or from the newest stored snapshot when there is no
// broker or it does not answer. The screen says of when the figures are. A value that is not known is null.
import { parseDecimal } from '@pentad/core/decimal';
import { costOf, type Cost, type Fill } from '@pentad/core/holding';
import type { Side } from '@pentad/core/sizing';
import { readGateState, type Desk } from '../broker/state.ts';

export interface Holding { symbol: string; qty: bigint; price: bigint | null; valueCents: bigint | null }
export interface Holdings { at: string; /** When it was read, which for a close is some minutes later. */ written: string; cashCents: bigint; valueCents: bigint | null; held: Holding[]; /** Names the broker shows no working stop for. Null when it was not asked. */ withoutStop: readonly string[] | null }

interface Snapshot { at: string; written: string; cash: number; value: number; positions: string }

/** Null when neither the broker nor a snapshot tells. */
export async function holdingsOf(db: D1Database, desk: Desk | null, account: string): Promise<Holdings | null> {
  const state = desk && await readGateState(desk, account);
  if (state?.positions && state.cashCents !== null) {
    const held = state.positions.map(({ symbol, qty, price, valueCents }) => ({ symbol, qty, price, valueCents })), { cashCents } = state;
    const at = desk!.now();
    return { at, written: at, cashCents, held, withoutStop: state.withoutStop, valueCents: held.reduce<bigint | null>((sum, h) => (sum === null || h.valueCents === null ? null : sum + h.valueCents), cashCents) };
  }
  const row = await db.prepare('SELECT taken_at AS at, created_at AS written, cash_cents AS cash, value_cents AS value, positions_json AS positions FROM equity_snapshots WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1').bind(account).first<Snapshot>();
  if (!row) return null;
  const held = (JSON.parse(row.positions) as { symbol: string; qty: string; price: string | null; value_cents: number }[]).map(p => ({ symbol: p.symbol, qty: parseDecimal(p.qty), price: p.price === null ? null : parseDecimal(p.price), valueCents: BigInt(p.value_cents) }));
  return { at: row.at, written: row.written, cashCents: BigInt(row.cash), valueCents: BigInt(row.value), held, withoutStop: null };
}

/** What each holding cost, from the fills in the journal; a name whose fills do not add up to what is held is left out. */
export async function costsOf(db: D1Database, account: string, mode: string, held: readonly Holding[]): Promise<Map<string, Cost>> {
  const { results } = await db.prepare(`SELECT o.symbol, o.side, f.qty, f.amount_cents AS cents, f.filled_at AS at FROM fills f JOIN orders o ON o.id = f.order_id
    WHERE o.account_id = ?1 AND o.mode = ?2 AND o.symbol IN (SELECT value FROM json_each(?3)) ORDER BY f.filled_at, f.rowid`).bind(account, mode, JSON.stringify(held.map(h => h.symbol))).all<{ symbol: string; side: Side; qty: string; cents: number; at: string }>();
  return new Map(held.flatMap((h): [string, Cost][] => {
    const fills = results.filter(r => r.symbol === h.symbol).map((r): Fill => ({ side: r.side, qty: parseDecimal(r.qty), cents: BigInt(r.cents), at: r.at }));
    const cost = costOf(fills, h.qty, h.symbol.includes('/') ? 'crypto' : 'us_equity');
    return cost ? [[h.symbol, cost]] : [];
  }));
}
