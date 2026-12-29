import { useCallback, useEffect, useState } from 'react';
import type { Difference, Differences as Data } from '@pentad/shared/schemas';
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { money, ukWhen } from '@pentad/core/format';
import { refresh, useApi } from '../api.ts';
import { useAccept } from '../passkey.ts';
import { Action } from './action.tsx';

const size = (n: bigint): bigint => (n < 0n ? -n : n);
/** One line for each, exact to the last digit: it is what the Owner accepts. */
function line(d: Difference): string {
  if (d.kind === 'cash') { const more = BigInt(d.alpaca_cents) - BigInt(d.pentad_cents); return `Cash: Alpaca has ${money(size(more))} ${more < 0n ? 'less' : 'more'}.`; }
  const more = parseDecimal(d.alpaca_qty) - parseDecimal(d.pentad_qty), one = size(more) === ONE, coin = d.symbol.includes('/');
  return `${d.symbol.split('/')[0]!}: Alpaca has ${formatDecimal(size(more))} ${coin ? 'unit' : 'share'}${one ? '' : 's'} ${more < 0n ? 'less' : 'more'}.`;
}

/** Why the figures moved or could not be taken now: the screen reads them again. */
const LOOK_AGAIN = new Set(['figures_moved', 'not_now']);
const MOVED = 'The figures have changed. Look at them again. Nothing was accepted.';

/** Under "Trading is stopped", when a difference that nothing explains stopped it (BRK-031, ADR-018). Accepting it never resumes trading. */
export function DifferenceCard() {
  const [read, retry] = useApi<Data>('/api/differences');
  /** The comparison whose figures were accepted. Until the next one, a minute later, a read may still bring it. */
  const [accepted, setAccepted] = useState<string | null>(null);
  const { accept, busy, touching, problem, code } = useAccept(useCallback((a: Data) => { setAccepted(a.compared_at); refresh(); }, []));
  useEffect(() => { if (code && LOOK_AGAIN.has(code)) refresh(); }, [code]);
  if (read.state === 'loading' || read.state === 'signed-out') return null;
  const again = <button type="button" className="btn outline block" onClick={retry}>Look again</button>;
  if (read.state !== 'ready') return <section className="card stopped" role="status"><h2>What does not match</h2><p className="sub">This could not be read. Trading stays stopped until you resume it.</p>{again}</section>;
  const { differences, can_accept, compared_at, as_of } = read.data, offline = read.saved !== null;
  const last = compared_at === null ? 'Pentad has not compared itself with Alpaca yet.' : `Last compared ${ukWhen(compared_at, as_of).replace('Today', 'today')} UK.`;
  if (!differences.length || (accepted !== null && accepted === compared_at)) return <section className="card stopped" role="status"><p className="sub">{accepted !== null ? 'Accepted. You can resume trading now.' : `Nothing is left that does not match. ${last}`}</p></section>;
  return (
    <section className="card stopped" aria-label="What does not match">
      <h2>{"The account does not match Pentad's records"}</h2>
      <ul className="differ">{differences.map(d => <li key={d.kind === 'cash' ? '' : d.symbol}>{line(d)}</li>)}</ul>
      <p className="sub">{"If you know why, Pentad can take Alpaca's figures from now on. What you accept is written down with these figures. Trading stays stopped until you resume it."}</p>
      {differences.some(d => d.kind === 'holding') && <p className="sub">Shares whose number changed get no new stop until you or Pentad set one.</p>}
      <p className="sub">{last}</p>
      {can_accept || offline ? <Action look="outline" busy={busy} offline={offline} problem={code === 'figures_moved' ? MOVED : problem} onClick={() => void accept(differences)}>{"Accept Alpaca's figures"}</Action>
        : <><p className="sub">These figures are not fresh, or not settled yet, so nothing can be accepted now. Try again in a minute.</p>{again}</>}
      {touching && <p className="foot" role="status">Use your passkey. Nothing is accepted until you do.</p>}
    </section>
  );
}
