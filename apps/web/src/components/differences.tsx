import { useCallback, useEffect, useState } from 'react';
import type { Difference, Differences as Data, MissingOrder } from '@pentad/shared/schemas';
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { money, ukWhen } from '@pentad/core/format';
import { refresh, useApi } from '../api.ts';
import { useAccept } from '../passkey.ts';
import { Action } from './action.tsx';
import { Changed } from './screen.tsx';
import { Short } from './short.tsx';

const size = (n: bigint): bigint => (n < 0n ? -n : n);
/** One line for each, exact to the last digit: it is what the Owner accepts. */
export function line(d: Difference, say: (cents: bigint) => string = money): string {
  if (d.kind === 'cash') { const more = BigInt(d.alpaca_cents) - BigInt(d.pentad_cents); return `Cash: Alpaca has ${say(size(more))} ${more < 0n ? 'less' : 'more'}.`; }
  const more = parseDecimal(d.alpaca_qty) - parseDecimal(d.pentad_qty), one = size(more) === ONE, coin = d.symbol.includes('/');
  return `${ticker(d.symbol)}: Alpaca has ${formatDecimal(size(more))} ${coin ? 'unit' : 'share'}${one ? '' : 's'} ${more < 0n ? 'less' : 'more'}.`;
}

const ticker = (symbol: string): string => symbol.split('/')[0]!;
export const orderLine = ({ symbol, open_at }: MissingOrder): string => (open_at === 'pentad' ? `${ticker(symbol)}: Alpaca does not list an order that Pentad has open.` : `${ticker(symbol)}: Alpaca has an order open that has ended in Pentad's records.`);

/** Why the figures moved or could not be taken now: the screen reads them again. */
const LOOK_AGAIN = new Set(['figures_moved', 'not_now']);
const MOVED = 'The figures have changed. Look at them again. Nothing was accepted.', CHANGED = 'This has changed. Look at it again. Nothing was accepted.';
/** An answer saved by the app before it knew of orders has none. It must not take the screen with Stop on it down. */
type Saved = Omit<Data, 'orders' | 'settled'> & Partial<Pick<Data, 'orders' | 'settled'>>;

/** What "Accept" is about. */
const acceptable = (d: Data): unknown => (d.can_accept ? [d.differences, d.orders] : null);
/** Under "Trading is stopped", when a difference that nothing explains stopped it (BRK-031, ADR-018). Accepting it never resumes trading. */
export function DifferenceCard() {
  const [read, retry, changed] = useApi<Data>('/api/differences', { about: acceptable });
  /** The comparison whose figures were accepted. Until the next one, a minute later, a read may still bring it. */
  const [accepted, setAccepted] = useState<string | null>(null);
  const [doubt, setDoubt] = useState(false);
  // Accepted is what an answer with nothing left in it says, and no other.
  const { accept, busy, touching, problem, code } = useAccept(useCallback((a: Saved) => { if (a.compared_at && a.differences.length + (a.orders?.length ?? 1) === 0) setAccepted(a.compared_at); else setDoubt(true); refresh(); }, []));
  useEffect(() => { if (code && LOOK_AGAIN.has(code)) refresh(); }, [code]);
  if (read.state === 'loading' || read.state === 'signed-out') return null;
  const again = <button type="button" className="btn outline block" onClick={retry}>Look again</button>;
  if (read.state !== 'ready') return <section className="card stopped"><Short as="h2" line="The difference could not be read" more={<p>Something at Alpaca isn’t as Pentad’s own records say, but the details didn’t load. Trading stays stopped until you resume it.</p>} />{again}</section>;
  const { differences, orders = [], settled = false, can_accept, compared_at, as_of } = read.data as Saved, offline = read.saved !== null;
  const last = compared_at === null ? 'Pentad has not compared itself with Alpaca yet.' : `Last compared ${ukWhen(compared_at, as_of).replace('Today', 'today')} UK.`;
  if (accepted !== null && accepted === compared_at) return <section className="card stopped" role="status"><p className="sub">Accepted. You can resume trading now.</p></section>;
  if (!differences.length && !orders.length) {
    return settled ? <section className="card stopped"><Short role="status" line="Everything matches again" more={<p>{last}</p>} /></section>
      : <section className="card stopped"><Short role="status" line="Being compared with Alpaca" more={<p>{`${last} Pentad compares again within a minute.`}</p>} />{again}</section>;
  }
  const figures = differences.length > 0, gone = orders.filter(o => o.open_at === 'pentad'), back = orders.length > gone.length, one = gone.length === 1;
  const it = one ? 'it' : 'them', held = differences.flatMap(d => (d.kind === 'holding' ? [ticker(d.symbol)] : []));
  const more = (
    <>
      {figures && <p>{"Alpaca and Pentad's own records don't say the same. If you know why, Pentad can take Alpaca's figures from now on. What you accept is written down with these figures. Trading stays stopped until you resume it."}</p>}
      {differences.some(d => d.kind === 'holding') && <p>Shares whose number changed get no new stop-loss, the order that sells when a price falls too far, until you or Pentad set one.</p>}
      {gone.length > 0 && <p>{!can_accept ? `The order${one ? '' : 's'} may still fill, or have filled. Pentad keeps asking.`
        : `Alpaca says it has no such order. ${figures ? `Pentad takes ${it} off its records with the figures.` : `Pentad can take ${it} off its records. That is written down. Trading stays stopped until you resume it.`} Nothing is done at Alpaca. For a stop-loss, Pentad places a new one. If ${one ? 'it turns' : 'one turns'} up at Alpaca after all, Pentad tells you, and cancels it unless it is a stop-loss.`}</p>}
      {back && <p>{"Alpaca has an order that Pentad's records say is over. Pentad cancels a buy or a sale there by itself. It leaves an old stop-loss alone: if Alpaca shows two for the same stock or coin, cancel the older one there. Nothing can be accepted until then."}</p>}
      {!can_accept && !back && <p>{`${figures ? 'These figures are' : 'This is'} not fresh, or not settled yet, so nothing can be accepted now. Pentad waits until that is clear.`}</p>}
      <p>{last}</p>
    </>
  );
  return (
    <section className="card stopped" aria-label="What does not match">
      <Short as="h2" line="The account does not match" more={more} />
      {changed && <Changed load={changed} />}
      <ul className="differ">{differences.map(d => <li key={d.kind === 'cash' ? '' : d.symbol}>{line(d)}</li>)}{orders.map(o => <li key={o.id}>{orderLine(o)}</li>)}</ul>
      {[
        // What only the Owner can do, and what somebody has to know before the tap.
        back && `Two stop-losses for ${orders.filter(o => o.open_at === 'alpaca').map(o => ticker(o.symbol)).join(', ')} at Alpaca? Cancel the older one there.`,
        held.length > 0 && `${held.join(', ')} ${held.length === 1 ? 'gets' : 'get'} no new stop-loss by ${held.length === 1 ? 'itself' : 'themselves'}.`,
        !can_accept ? 'Nothing can be accepted yet.' : held.length === 0 && 'Trading stays stopped until you resume it.',
      ].filter(l => l !== false).map(l => <p key={l} className="sub">{l}</p>)}
      {can_accept ? <Action look="outline" busy={busy} offline={offline} problem={code === 'figures_moved' ? (figures ? MOVED : CHANGED) : problem ?? (doubt ? 'Pentad could not confirm that. Look at it again.' : null)} onClick={() => { setDoubt(false); void accept({ differences, orders }); }}>{figures ? "Accept Alpaca's figures" : `Take ${it} off Pentad's records`}</Action>
        : again}
      {touching && <p className="foot" role="status">Use your passkey. Nothing is accepted until you do.</p>}
    </section>
  );
}
