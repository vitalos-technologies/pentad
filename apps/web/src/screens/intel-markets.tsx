import type { IntelCrypto as Coins, IntelSectors as Data } from '@pentad/shared/schemas';
import { signedPct, ukDay } from '@pentad/core/format';
import { FeedRow, Fold, Level, Points, Readings, Scale, Way } from '../components/intel.tsx';
import { Lines } from '../components/intel-charts.tsx';
import { Credit, Heading, LinkRow, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { Link } from '../router.tsx';
import { intelPath } from '../routes.ts';

type Sector = Data['sectors'][number];
const Card = ({ of: s, asOf }: { of: Sector; asOf: string }) => (
  <article className="card sect wide" aria-label={s.sector}>
    <div className="sect-top"><h2>{s.sector}</h2><Points value={s.value} /></div>
    {s.value === null ? <p className="sub wraps">Too few stocks have a reading.</p> : <><Scale value={s.value} /><div className="sect-line"><Way direction={s.direction} />{s.risks > 0 && <span className="c-amber">{s.risks === 1 ? '1 risk' : `${s.risks} risks`}</span>}</div></>}
    <dl className="sect-figs">
      <div><dt>Last session</dt><dd>{s.performance_bps === null ? 'Not known' : <span className={tone(s.performance_bps)}>{signedPct(BigInt(s.performance_bps), 1)}</span>}</dd></div>
      <div><dt>Stories, 24 h</dt><dd>{s.stories_24h}</dd></div><div><dt>Stocks read</dt><dd>{`${s.covered} of ${s.members}`}</dd></div>
    </dl>
    {(s.names.length > 0 || s.feed.length > 0) && (
      <Fold title="Stocks and news" icon="layers">
        <ul className="sect-names">{s.names.map(n => <li key={n.symbol}><Link to={intelPath(n.symbol)}><b className="tk">{n.symbol}</b>{s.leaders.includes(n.symbol) && <span className="own">Leads</span>}{s.laggards.includes(n.symbol) && <span className="own">Trails</span>}<Way direction={n.direction} /><Points value={n.overall} /></Link></li>)}</ul>
        {s.feed.map(f => <FeedRow key={f.id} of={f} asOf={asOf} />)}
      </Fold>
    )}
  </article>
);

/** Screen 70: the sectors, the one with the best sentiment first. */
export const IntelSectors = () => (
  <Screen<Data> id="70-intel-sectors" path="/api/intelligence/sectors" back={{ label: 'Intelligence', to: '/intelligence' }} title={{ text: 'Sectors' }} loading={<Skeleton blocks={[[190, 8, 'wide'], [190, 12, 'wide'], [190, 12, 'wide'], [150, 12, 'wide']]} />}>
    {({ sectors, as_of, credits }) => (
      <>
        {sectors.length === 0 && <p className="plain">No sector has a reading yet.</p>}
        {sectors.map(s => <Card key={s.sector} of={s} asOf={as_of} />)}
        {credits.map(c => <Credit key={c.url} of={c} />)}
      </>
    )}
  </Screen>
);

/** 0 is extreme fear and 100 extreme greed, by whoever makes the index. It is about all coins together and no reading of ours. */
const Mood = ({ of: m, asOf }: { of: NonNullable<Coins['mood']>; asOf: string }) => (
  <>
    <section className="card intel-top wide">
      <Short line="Mood of the whole market" more={<><p>The Fear and Greed Index says how people feel about coins at the moment. 0 is great fear, 100 is great greed, 50 is the middle.</p><p>It is about all coins together, not about any one, and it doesn’t count in a coin’s reading.</p></>} />
      <div className="it-row"><b className="it-num">{m.value}</b><span className="way">{m.label}</span><span className="muted mood-was">{m.before === null ? ukDay(`${m.day}T12:00:00Z`, asOf) : `${m.before} the day before`}</span></div>
      <span className="scale mood" aria-hidden="true"><i style={{ left: `${m.value}%` }} /></span>
      <div className="mood-ends" aria-hidden="true"><span>Fear</span><span>Greed</span></div>
    </section>
    {m.history.length > 1 && <Lines days={m.history.map(h => h.day)} series={[{ name: 'Mood', look: 'lime', values: m.history.map(h => h.value) }]} zero={50} text={v => ({ said: String(v), drawn: <b>{v}</b> })} asOf={asOf} />}
  </>
);

/** Whoever makes the index is named right under it, and the others at the end as everywhere. */
const ofMood = (c: Coins['credits'][number]): boolean => /greed/i.test(c.text);
/** Screen 71. */
export const IntelCrypto = () => (
  <Screen<Coins> id="71-intel-crypto" path="/api/intelligence/crypto" back={{ label: 'Intelligence', to: '/intelligence' }} title={{ text: 'Crypto' }} loading={<Skeleton blocks={[[145, 14, 'wide'], [199, 12, 'wide'], [17, 9], [25, 20], [160, 9, 'wide'], [25, 20], [81, 9, 'wide'], [25, 20], [58, 9, 'wide'], [44, 12, 'wide'], [17, 9]]} />}>
    {({ mood, market, coins, feed, as_of, credits }) => (
      <>
        {mood ? <Mood of={mood} asOf={as_of} /> : <p className="plain">No reading of the market&rsquo;s mood today.</p>}
        {credits.filter(ofMood).map(c => <Credit key={c.url} of={c} />)}
        {market.length > 0 && <><Heading>All coins</Heading><Readings of={market} asOf={as_of} /></>}
        <Heading>Coins</Heading>
        {coins.length === 0 ? <p className="plain">No coin is on your list.</p> : <div className="card list wide">{coins.map(c => (
          <Link key={c.symbol} className="row" to={intelPath(c.symbol)}><Logo symbol={c.symbol} mark={c.logo} size={34} /><span className="row-main"><span className="tk">{c.symbol}</span>{c.line && <span className="sub wraps said">{c.line}</span>}{c.risk && <span className="risk-of">Risk <Level level={c.risk} /></span>}</span><span className="row-num"><Points value={c.overall} /><Way direction={c.direction} /></span></Link>
        ))}</div>}
        {feed.length > 0 && <><Heading>Newest</Heading><div className="card list wide">{feed.map(f => <FeedRow key={f.id} of={f} asOf={as_of} />)}</div></>}
        <LinkRow to="/discover" icon="compass" label="Discover coins" />
        {credits.filter(c => !ofMood(c)).map(c => <Credit key={c.url} of={c} />)}
      </>
    )}
  </Screen>
);
