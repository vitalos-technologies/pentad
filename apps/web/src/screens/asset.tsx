import type { Asset as Data } from '@pentad/shared/schemas';
import { plainPct, ukDay } from '@pentad/core/format';
import { AreaChart } from '../components/area-chart.tsx';
import { Icon } from '../components/icon.tsx';
import { AgentIcon, AGENTS, CallPill, Credit, Cta, Heading, LinkRow, Logo, Whole } from '../components/parts.tsx';
import { LastPrice, priceWords } from '../components/last-price.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';
import { apiPath, assetPath, reportPath } from '../routes.ts';
import { VERDICT_TONES, againstLook, againstWords, what } from '../words.ts';

const Research = ({ data: { symbol, research, as_of } }: { data: Data }) => (
  <div className="card research wide">
    {(['fundamentals', 'sentiment', 'technicals'] as const).map(check => {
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

const Ready = ({ data }: { data: Data }) => {
  const { symbol, agree, proposal: p } = data;
  return (
    <>
      <div className="ident big"><Logo symbol={symbol} mark={data.logo} size={40} /><div className="ident-main"><h1 className="ident-name xl">{data.name}</h1><div className="sub xl">{symbol}</div></div>{data.call && <CallPill call={data.call} />}</div>
      <LastPrice quote={data} look="small" />
      {data.series.prices.length > 0 && <>
        <Link className="chart" to={assetPath(symbol, '/chart')} aria-label="Advanced chart"><AreaChart values={data.series.prices.map(Number)} compare={data.series.average.map(v => v === null ? null : Number(v))} height={112} fill={0.75} label={`${data.name} against its 200-day average: ${priceWords(data)}.`} /></Link>
        <div className="legend under"><span className="lg"><i className="ln" />Price</span><span className="lg"><i className="ln dash" />200-day average</span></div>
      </>}
      <Heading right={agree.of > 0 && <span className="agree"><span className={agree.count === agree.of ? 'c-mint' : 'muted'}><Icon name="circle-check" /></span><b>{`${agree.count} of ${agree.of} agree`}</b></span>}>Research</Heading>
      <Research data={data} />
      {data.against && <Link className="note lockline" to={reportPath('latest', symbol, data.against.check)}><AgentIcon agent={data.against.check} size={20} /><span className={againstLook(data.against)}><Whole>{againstWords(data.against)}</Whole></span></Link>}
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
    loading={<Skeleton blocks={[[44, 12], [42, 3], [112, 14], [18, 3], [25, 25], [270, 10, 'wide'], [73, 24], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
