import type { ProfitLoss as Data } from '@pentad/shared/schemas';
import { signedMoney, ukDay } from '@pentad/core/format';
import { Heading, KeyValues, LinkRow, Logo, tone, Whole } from '../components/parts.tsx';
import { Hero } from '../components/hero.tsx';
import { useRange } from '../components/range.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { assetPath } from '../routes.ts';

const Ready = ({ data }: { data: Data }) => {
  const amount = useAmount(), signed = (cents: number): string => amount(cents, signedMoney), day = (d: string): string => ukDay(`${d}T12:00:00Z`, data.as_of);
  const { period, parts, cost_not_known: unknown, not_explained: strange } = data;
  if (!period || !parts) return <p className="plain">Starts with the second US close.</p>;
  const line = (label: string, cents: number): readonly [string, string, string] => [label, signed(cents), tone(cents)];
  const apart = (cents: number): string => (cents === 0 ? amount(0) : `${amount(Math.abs(cents))} ${cents > 0 ? 'more' : 'less'}`);
  const known = parts.made_cents !== null && parts.open_cents !== null;
  return (
    <>
      <Hero look={`mid ${tone(parts.change_cents)}`}>{signed(parts.change_cents)}</Hero>
      <Short line={`${day(period.from)} to ${day(period.to)}`} more={<p>{`When New York closed on ${day(period.from)} you had ${amount(period.from_cents)} in all. When it closed on ${day(period.to)} you had ${amount(period.to_cents)}.`}</p>} />
      <Heading beside={parts.paid_cents !== 0 && <More about="money paid in"><p>Money you pay in is not a gain, and money you take out is not a loss. So it has a line of its own.</p></More>}>Where it came from</Heading>
      <KeyValues rows={[
        ...(known ? [line('Gains made by selling', parts.made_cents!), line('Change in what is held', parts.open_cents!)] : [line('Gains, made and open together', parts.gain_cents)]),
        line('Dividends', parts.income_cents), line('Fees', parts.fees_cents), // Neither is a gain or a loss, so neither has a sign or a colour of one.
        [parts.paid_cents < 0 ? 'Money taken out' : 'Money paid in', amount(Math.abs(parts.paid_cents))], ['Not explained', apart(parts.not_explained_cents)], line('Change in value', parts.change_cents),
      ]} />
      {!known && <Short line={`Cost not known: ${unknown.join(', ')}`} more={<p>Pentad doesn’t know what was paid for it. So it can’t say how much of the gain was made by selling, and how much is in what you still hold.</p>} />}
      {(strange.names.length > 0 || strange.cash_cents !== 0) && <Short look="c-amber" line={`Not explained: ${[...strange.names.map(n => `the number held of ${n}`), ...(strange.cash_cents ? [`${apart(strange.cash_cents)} in cash`] : [])].join(', ')}`} more={<p>Pentad has no record of where this came from, so it doesn’t count it as a gain or a loss.</p>} />}
      <Heading right={<span className="muted">Gain or loss</span>}>By stock</Heading>
      {data.names.length === 0 ? <p className="plain">Nothing was held in this time.</p> : (
        <div className="card list wide">
          {data.names.map(n => (
            <Link key={n.symbol} className="row hold" to={assetPath(n.symbol)}>
              <Logo symbol={n.symbol} mark={n.logo} size={33} />
              <div className="row-main"><div className="tk">{n.symbol}</div><div className="sub"><Whole>{n.made_cents === null || n.open_cents === null ? n.sub : [n.made_cents !== 0 && `Made ${signed(n.made_cents)}`, n.open_cents !== 0 && `Open ${signed(n.open_cents)}`].filter(Boolean).join(' · ') || n.sub}</Whole></div></div>
              <div className="row-num">{n.gain_cents === null ? <div className="chg c-amber">Not explained</div> : <div className={`num ${tone(n.gain_cents)}`}>{signed(n.gain_cents)}</div>}</div>
            </Link>
          ))}
        </div>
      )}
      <LinkRow to="/closed-positions" icon="briefcase-business" label="Closed positions" look="wide" />
    </>
  );
};

/** Below the ranges. Also while the figures of a range just chosen are on their way: those of another never stand under it. */
const BLOCKS = [[44, 18], [35, 12], [25, 20], [202, 9], [25, 20], [220, 9, 'wide'], [44, 12, 'wide']] as const;
export const ProfitLoss = () => {
  const [range, ranges] = useRange();
  return (
    <Screen<Data> id="26-profit-loss" path={`/api/profit-loss?range=${range}`} back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Profit and loss' }} loading={<Skeleton blocks={[[39, 15], ...BLOCKS]} />} without={ranges}>
      {data => <>{ranges}{data.range === range ? <Ready data={data} /> : <Skeleton blocks={BLOCKS} />}</>}
    </Screen>
  );
};
