import type { Portfolio } from '@pentad/shared/schemas';
import { signedPct } from '@pentad/core/format';
import { useAmount } from '../hidden.ts';
import { useTimer } from '../now.ts';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';
import { Logo, tone } from './parts.tsx';
import { safetyOf } from './safety.tsx';

/** What is held, with its value and return: the same rows on Portfolio and on Today's own tab for it. */
export const Holdings = ({ of: data }: { of: Portfolio }) => {
  const amount = useAmount(), bare = new Set(safetyOf(useTimer().now)?.no_stop?.map(h => h.symbol));
  return data.holdings.length === 0 ? <p className="plain">Nothing held yet.</p> : (
    <div className="card list wide">
      {data.holdings.map(h => (
        <Link key={h.symbol} className="row hold" to={positionPath(h.symbol)}>
          <Logo symbol={h.symbol} mark={h.logo} size={33} />
          <div className="row-main"><div className="tk">{h.symbol}</div><div className={`sub ${bare.has(h.symbol) ? 'c-coral' : ''}`}>{bare.has(h.symbol) ? 'No working stop-loss' : h.sub}</div></div>
          <div className="row-num"><div className="num">{h.value_cents === null ? 'No price' : amount(h.value_cents)}</div>{h.return_bps === null ? <div className="chg muted">Not known</div> : <div className={`chg ${tone(h.return_bps)}`}>{signedPct(BigInt(h.return_bps), 2)}</div>}</div>
        </Link>
      ))}
    </div>
  );
};
