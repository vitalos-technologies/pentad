import type { Asset as Data } from '@pentad/shared/schemas';
import { plainPct, price, signedMoney, signedPct, ukDay, ukWhen } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { AgentIcon, AGENTS, CallPill, Chevron, Credit, Cta, Heading, LinkRow, Logo, Whole, tone } from '../components/parts.tsx';
import { LastPrice } from '../components/last-price.tsx';
import { PriceChart } from '../components/price-chart.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { Link, secure } from '../router.tsx';
import { apiPath, assetPath, positionPath, reportPath } from '../routes.ts';
import { VERDICT_TONES, againstLook, againstWords, what } from '../words.ts';

const CHECKS = ['fundamentals', 'sentiment', 'technicals'] as const;
/** Nothing known of any of the three, for one and the same reason: that is said once. */
const noneOf = (r: Data['research']): string | null => (CHECKS.every(c => r[c].state === 'none' && r[c].text === r.fundamentals.text) ? r.fundamentals.text : null);
const Research = ({ data: { symbol, research, as_of } }: { data: Data }) => (noneOf(research) !== null ? <p className="plain">{noneOf(research)}</p> :
  <div className="card research wide">
    {CHECKS.map(check => {
      const v = research[check];
      const body = (
        <>
          <AgentIcon agent={check} size={28} />
          <div>
            <div className="rs-top"><b>{AGENTS[check].name}</b><b className={VERDICT_TONES[v.state]}>{v.label}</b></div>
            {v.bullish_bps !== null && <div className="bar" aria-hidden="true"><i style={{ width: `${v.bullish_bps / 100}%` }} /></div>}
            <p>{v.text}{v.unchanged_since && ` Unchanged since ${ukDay(v.unchanged_since, as_of)}.`}</p>
          </div>
        </>
      );
      // Where the first and the last lead is the Owner's walkthrough (design/navigation.md). Sentiment has no place there, so it leads to what it read, once there is a report.
      if (check === 'sentiment' && v.state === 'none') return <div key={check} className="rs">{body}</div>;
      return <Link key={check} className="rs" to={check === 'fundamentals' ? '/news' : check === 'technicals' ? assetPath(symbol, '/chart') : reportPath('latest', symbol, check)}>{body}</Link>;
    })}
  </div>
);

/** "2.4M": a volume is read at a glance. */
const short = (n: number): string => { const [by, unit] = n >= 1e9 ? [1e9, 'B'] as const : n >= 1e6 ? [1e6, 'M'] as const : n >= 1e4 ? [1e3, 'K'] as const : [1, ''] as const; return `${(n / by).toFixed(by === 1 ? 0 : 1)}${unit}`; };
const Figures = ({ day, asOf }: { day: NonNullable<Data['day']>; asOf: string }) => (
  <>
    <Heading right={<span className="muted">{ukDay(`${day.on}T12:00:00Z`, asOf)}</span>}>Key figures</Heading>
    <dl className="card figures wide">
      {([['Open', price(day.open)], ['Close before', day.before === null ? 'Not known' : price(day.before)], ['High', price(day.high)], ['Low', price(day.low)], ['Year high', price(day.year_high)], ['Year low', price(day.year_low)], ['Volume', short(day.volume)]] as const).map(([name, value]) => <div key={name}><dt>{name}</dt><dd data-fig="">{value}</dd></div>)}
    </dl>
  </>
);
const Stories = ({ data: { news, as_of } }: { data: Data }) => (
  <>
    <Heading right={<Link className="muted" to="/news">All news</Link>}>News</Heading>
    <div className="card stories wide">
      {news.map(n => {
        const body = <><b>{n.headline}</b><span className="sub">{[ukDay(n.published_at, as_of), n.source].filter(Boolean).join(' · ')}</span></>;
        return n.url && secure(n.url) ? <a key={n.id} href={n.url} target="_blank" rel="noopener noreferrer">{body}</a> : <div key={n.id}>{body}</div>;
      })}
    </div>
  </>
);
const Held = ({ symbol, asOf, of }: { symbol: string; asOf: string; of: NonNullable<Data['holding']> }) => {
  const amount = useAmount();
  return (
    <Link className="card held wide" to={positionPath(symbol)}>
      <div><b>You own</b><span className="sub">{`${of.qty} ${symbol.includes('/') ? 'units' : 'shares'}`}</span>{of.at !== null && <span className="sub">{`Figures of ${ukWhen(of.at, asOf).replace('Today', 'today')} UK`}</span>}</div>
      <div className="row-num"><b className="num">{of.value_cents === null ? 'Not known' : amount(of.value_cents)}</b>{of.return_cents !== null && of.return_bps !== null && <span className={tone(of.return_cents)}>{`${amount(of.return_cents, signedMoney)} (${signedPct(BigInt(of.return_bps), 1)})`}</span>}</div>
      <Chevron />
    </Link>
  );
};

const Ready = ({ data }: { data: Data }) => {
  const { symbol, agree, proposal: p } = data;
  return (
    <>
      <div className="ident big"><Logo symbol={symbol} mark={data.logo} size={40} /><div className="ident-main"><h1 className="ident-name xl">{data.name}</h1><div className="sub xl">{symbol}</div></div>{data.call && <CallPill call={data.call} />}</div>
      <LastPrice quote={data} look="small" />
      <PriceChart of={data} />
      {data.holding && <Held symbol={symbol} asOf={data.as_of} of={data.holding} />}
      {data.sample && <div className="buysell"><Link className="btn outline" to={assetPath(symbol, '/order')}>{data.holding ? 'Sell' : 'Buy'}</Link></div>}
      <Heading right={agree.of > 0 && <span className="agree"><span className={agree.count === agree.of ? 'c-mint' : 'muted'}><Icon name="circle-check" /></span><b>{`${agree.count} of ${agree.of} agree`}</b></span>}>Research</Heading>
      <Research data={data} />
      {data.against && <Link className="note lockline" to={reportPath('latest', symbol, data.against.check)}><AgentIcon agent={data.against.check} size={20} /><span className={againstLook(data.against)}><Whole>{againstWords(data.against)}</Whole></span></Link>}
      {data.news.length > 0 && <Stories data={data} />}
      {data.day && <Figures day={data.day} asOf={data.as_of} />}
      {p && <Cta icon="file-text" to="/proposals" title={`${what({ side: p.side, symbol })}${p.weight_bps === null ? '' : ` · ${plainPct(BigInt(p.weight_bps))} of portfolio`}`} sub={data.mode === 'paper' ? 'Review paper proposal' : 'Review proposal'} />}
      {!p && data.waiting && <p className="note lockline"><Icon name="clock" size={16} /><span>{data.waiting}</span></p>}
      {Object.values(data.research).some(v => v.state !== 'none') && <LinkRow to={reportPath('latest', symbol)} icon="file-text" label="Agent report" />}
      <Credit of={data.credit} />
    </>
  );
};

export const Asset = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="09-asset" prices={() => [symbol]} path={apiPath('assets', symbol)} back={{ label: 'Today', to: '/' }} missing="Pentad does not cover this name."
    right={(data, pill) => (
      // The mockup has "Sample data" where every other screen has the mode; on real data the mode is back in its place.
      <span className="hdr-right">{data?.sample && data.mode === 'paper' ? <span className="sample">Sample data</span> : pill}<Link className="star" to={data && !data.pinned ? `/watchlist?add=${encodeURIComponent(symbol)}` : '/watchlist'} aria-label={data && !data.pinned ? 'Add to watchlist' : 'Watchlist'}><Icon name="star" size={24} /></Link></span>
    )}
    loading={<Skeleton blocks={[[44, 12], [47, 3], [208, 14], [64, 14], [25, 25], [274, 10, 'wide'], [25, 25], [66, 10, 'wide'], [25, 25], [158, 10, 'wide'], [73, 24], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
