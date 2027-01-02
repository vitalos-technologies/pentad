import type { PortfolioHistory as Data } from '@pentad/shared/schemas';
import { signedMoney, ukDay, ukWhen } from '@pentad/core/format';
import { Heading, KeyValues, Logo, share, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { Link, isDay, useKept } from '../router.tsx';
import { assetPath } from '../routes.ts';

type Event = NonNullable<Data['day']>['events'][number];
/** What it was, in words: the money beside it has no sign, because what a buy costs is no loss. */
const WHAT = {
  buy: () => 'Bought', sell: () => 'Sold', dividend: () => 'Dividend', split: () => 'Split', fee: e => ((e.cents ?? 0) > 0 ? 'Fee given back' : 'Fee'),
  money: e => (e.cents === null ? 'Moved in or out' : e.cents < 0 ? 'Taken out' : 'Paid in'), other: e => (e.cents === null ? 'Something else' : e.cents < 0 ? 'Something else, out' : 'Something else, in'),
} as const satisfies Record<Event['kind'], (e: Event) => string>;

const Ready = ({ data, asked, open }: { data: Data; asked: string | null; open: (day: string) => void }) => {
  const amount = useAmount(), day = (d: string): string => ukDay(`${d}T12:00:00Z`, data.as_of), { day: shown } = data;
  if (data.days.length === 0) return <Short line="Starts with the first US close" more={<p>Pentad writes down what you hold each time New York closes. The first day shows here once Alpaca is connected.</p>} />;
  return (
    <>
      {shown === null ? <><Heading>{asked === null ? 'No day' : day(asked)}</Heading><Short line="What was held then is not known." more={<p>Pentad has no record of this day.</p>} /></> : (
        <>
          <Heading beside={<More about="this day"><p>{`What you held then, as Alpaca gave it ${ukWhen(shown.taken_at, data.as_of).replace('Today', 'today')} UK.`}</p></More>}>{day(shown.date)}</Heading>
          <KeyValues rows={[['Value', amount(shown.value_cents)], ['Cash', amount(shown.cash_cents)]]} />
          {shown.holdings.length === 0 ? <p className="plain">Nothing was held.</p> : (
            <div className="card list wide below">
              {shown.holdings.map(h => (
                <Link key={h.symbol} className="row hold" to={assetPath(h.symbol)}>
                  <Logo symbol={h.symbol} mark={h.logo} size={33} />
                  <div className="row-main"><div className="tk">{h.symbol}</div><div className="sub">{`${h.qty} held`}</div></div>
                  <div className="row-num"><div className="num">{amount(h.value_cents)}</div><div className="chg muted">{share(h.weight_bps)}</div></div>
                </Link>
              ))}
            </div>
          )}
          {shown.since === null ? <p className="plain">The first day stored</p> : (
            <>
              <Heading>{`Since ${day(shown.since)}`}</Heading>
              {shown.events.length === 0 ? <p className="plain">No trade or payment.</p> : (
                <div className="card list wide">
                  {shown.events.map((e, k) => (
                    <div key={k} className="row hold">
                      <div className="row-main"><div className="tk">{[WHAT[e.kind](e), e.symbol].filter(Boolean).join(' ')}</div><div className="sub">{[e.qty, e.day_only ? ukDay(e.at, data.as_of) : `${ukWhen(e.at, data.as_of).replace('Today', 'today')} UK`, !e.ours && 'outside Pentad'].filter(Boolean).join(' · ')}</div></div>
                      <div className="row-num"><div className="num">{e.cents === null ? '—' : amount(Math.abs(e.cents))}</div></div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
      <Heading>US closes</Heading>
      <div className="card list wide">
        {data.days.map(d => (
          <button key={d.date} type="button" className="row dayrow" aria-pressed={d.date === (shown?.date ?? asked)} onClick={() => { open(d.date); window.scrollTo(0, 0); }}>
            <span className="row-main tk">{day(d.date)}</span>
            {d.value_cents === null ? <span className="muted">Not stored</span> : <span className="row-num"><span className="num">{amount(d.value_cents)}</span>{d.change_cents !== null && <span className={`chg ${tone(d.change_cents) || 'muted'}`}>{amount(d.change_cents, signedMoney)}</span>}</span>}
          </button>
        ))}
      </div>
    </>
  );
};

export const PortfolioHistory = () => {
  const [day, open] = useKept<string | null>('day', null, isDay);
  return (
    <Screen<Data> id="27-portfolio-history" path={`/api/portfolio-history${day === null ? '' : `?day=${day}`}`} back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Portfolio history' }} loading={<Skeleton blocks={[[25, 20], [62, 9], [166, 12, 'wide'], [25, 20], [18, 12], [25, 20], [232, 9, 'wide']]} />}>
      {data => <Ready data={data} asked={day} open={open} />}
    </Screen>
  );
};
