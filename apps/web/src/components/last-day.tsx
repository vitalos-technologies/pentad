import type { LastDay as Data } from '@pentad/shared/schemas';
import { signedMoney, signedPct, ukDay } from '@pentad/core/format';
import { useAmount } from '../hidden.ts';
import { Whole, tone } from './parts.tsx';

/** How the last day went (APP-263): "+$310.00 (+0.30%) since 29 Dec", or "… on 30 Dec" while New York has not opened again. Nothing before the first close.
 *  On Portfolio, below it, the name that changed the most in money (APP-264): which, never why. */
export const LastDay = ({ of: d, asOf, largest = false }: { of: Data | null | undefined; asOf: string; largest?: boolean }) => {
  const amount = useAmount();
  if (!d) return null;
  const day = ukDay(`${d.to ?? d.from}T12:00:00Z`, asOf), when = d.to === null ? `since ${day}` : `on ${day}`;
  if (d.change_cents === null || d.change_bps === null) return <p className="lastday muted">{`Change ${when} not known`}</p>;
  return <><p className="lastday"><b className={tone(d.change_cents)}><Whole>{`${amount(d.change_cents, signedMoney)} (${signedPct(BigInt(d.change_bps), 2)})`}</Whole></b><span className="muted">{when}</span></p>
    {largest && d.largest && <p className="lastmost muted">Largest change: {d.largest.symbol} <Whole>{amount(d.largest.change_cents, signedMoney)}</Whole></p>}</>;
};
