import type { PaperBalance, Today as Data } from '@pentad/shared/schemas';
import { money, plainPct, signedPct, ukClock, ukDay, ukWhen } from '@pentad/core/format';
import { LOOKED_AT, useApi } from '../api.ts';
import { AreaChart } from '../components/area-chart.tsx';
import { dayWords } from '../components/finger.tsx';
import { Hero } from '../components/hero.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { commonTime, ListTime, NowPrice, PriceTime } from '../components/last-price.tsx';
import { LastDay } from '../components/last-day.tsx';
import { CallPill, Cta, LinkRow, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { SinceLast } from '../components/since-last.tsx';
import { Short } from '../components/short.tsx';
import { AllStocks, Held } from '../components/today-lists.tsx';
import { HIDDEN, useHidden } from '../hidden.ts';
import { Link, oneOf, useKept } from '../router.tsx';
import { namePath } from '../routes.ts';
import { nextEvening, PRACTICE } from '../words.ts';

type Run = NonNullable<Data['run']>;
const RUN: Record<Run['status'], { icon: IconName; tone: string; text: (r: Run) => string }> = {
  scheduled: { icon: 'clock', tone: 'muted', text: () => 'Next run today, 21:15 UK' },
  running: { icon: 'clock', tone: 'c-lime', text: r => (r.total ? `Researching: ${r.done} of ${r.total}` : 'Run in progress') },
  complete: { icon: 'circle-check', tone: 'c-mint', text: r => `${r.done} of ${r.total} researched` },
  degraded: { icon: 'info', tone: 'c-amber', text: r => `${r.done} of ${r.total} researched` },
  failed: { icon: 'circle-x', tone: 'c-coral', text: () => 'Last run failed' },
};

const RunRow = ({ run, asOf }: { run: Data['run']; asOf: string }) => {
  if (!run) return <p className="runrow muted">{`The first run is ${nextEvening(asOf)}.`}</p>;
  const { icon, tone: look, text } = RUN[run.status];
  return (
    <Link className="runrow" to="/runs/latest">
      <span className={look}><Icon name={icon} /></span><b className={run.status === 'failed' ? look : undefined}>{text(run)}</b>
      {run.finished_at && <span className="muted">{ukWhen(run.finished_at, asOf)}</span>}
    </Link>
  );
};

const ProposalCard = ({ proposals: { waiting, first } }: { proposals: Data['proposals'] }) => {
  if (!waiting || !first) return null;
  const what = `${first.side === 'buy' ? 'Buy' : 'Sell'} ${first.symbol}`;
  return <Cta icon="file-text" to="/proposals" title={`${waiting} proposal${waiting === 1 ? '' : 's'} to review`} sub={first.weight_bps === null ? what : `${what} · ${plainPct(BigInt(first.weight_bps))} of portfolio`} />;
};

const Watchlist = ({ items, asOf }: { items: Data['watchlist']; asOf: string }) => {
  const time = commonTime(items.filter(w => w.price !== null), asOf);
  return <>
    <p className="listhead"><ListTime of={time} /><Link to="/watchlist" aria-label="Edit watchlist">Edit<Icon name="settings-2" size={18} /></Link></p>
    {items.length === 0 ? <p className="plain">Nothing on your watchlist yet.</p> : (
      <div className="card list wide">
        {items.map(w => (
          <Link key={w.symbol} className="row wl" to={namePath(w)}>
            <Logo symbol={w.symbol} mark={w.logo} />
            <div className="row-main"><div className="tk">{w.symbol}</div><div className="sub">{w.sub}</div></div>
            {w.change_bps !== null && <b className={`wl-move ${tone(w.change_bps)}`}>{signedPct(BigInt(w.change_bps), 1)}</b>}
            <div className="row-num"><div className="num">{w.price === null ? 'No price' : <NowPrice symbol={w.symbol} value={w.price} />}</div>{w.price !== null && <PriceTime row={w} list={time} asOf={asOf} />}</div>
            {w.call && <CallPill call={w.call} />}
          </Link>
        ))}
      </div>
    )}
    <LinkRow to="/discover?pick" icon="circle-plus" label="Add stocks and coins" look="wide" />
  </>;
};

const LISTS = ['Watchlist', 'All stocks', 'Portfolio'] as const;
/** What is followed, all there is, and what is held, one at a time under the balance (APP-306). */
const Lists = ({ data }: { data: Data }) => {
  const [list, show] = useKept<(typeof LISTS)[number]>('list', 'Watchlist', oneOf(LISTS));
  return <>
    <div className="seg3 lists" role="group" aria-label="List">{LISTS.map(l => <button key={l} type="button" aria-pressed={l === list} onClick={() => show(l)}>{l}</button>)}</div>
    {list === 'Watchlist' ? <Watchlist items={data.watchlist} asOf={data.as_of} /> : list === 'All stocks' ? <AllStocks /> : <Held />}
  </>;
};

/** While Pentad has no value of its own, the balance of the practice account it will trade with, said to be just that (APP-308). */
const AtAlpaca = ({ hidden }: { hidden: boolean }) => {
  const [loaded] = useApi<PaperBalance>(LOOKED_AT), look = loaded.state === 'ready' ? loaded.data : null, account = look?.account;
  // The balance is on no phone, so it comes a moment after the rest: a block of its size keeps its place.
  if (loaded.state === 'loading') return <div className="to-come" aria-busy="true" aria-label="Loading your balance"><i className="sk" /><i className="sk" /></div>;
  if (!look || look.state === 'off') return <><Link to="/portfolio"><Hero>—</Hero></Link><Short line="No value yet" more={<p>What you have in all shows here once Alpaca is connected and has answered.</p>} /></>;
  return <>
    <Hero>{!account ? '—' : hidden ? HIDDEN : money(BigInt(account.equity_cents), true)}</Hero>
    <Short line={account ? `Alpaca paper account, ${ukDay(account.read_at, look.as_of)}, ${ukClock(account.read_at)} UK` : look.state === 'later' ? 'Not asked just now' : 'Alpaca did not answer'} more={<p>This is practice money at Alpaca, not real money. Pentad can only look at it. It can’t place orders there yet, so a gain or a loss here is not Pentad’s doing.{look.state === 'later' && ' Pentad doesn’t ask Alpaca while its evening work runs, or once it has asked as often as it may in a day.'}</p>} />
  </>;
};

const Ready = ({ data }: { data: Data }) => {
  const [hidden, toggle] = useHidden();
  const { value_cents: value, since_start_bps: since, benchmark_bps: benchmark } = data.portfolio;
  const sinceStart = since === null ? 'Return not known yet' : `${signedPct(BigInt(since), 2)} since start`;
  const buyAndHold = benchmark === null ? null : signedPct(BigInt(benchmark), 2);
  return (
    <>
      <section className="pv">
        <div className="pv-top">
          <span className="pv-label"><Link to="/portfolio">Portfolio value</Link><button type="button" className="eye" onClick={toggle} aria-pressed={hidden} aria-label="Hide amounts"><Icon name="eye" size={18} /></button></span>
          {data.sample && <span className="sample">Sample data</span>}
        </div>
        {value === null ? <AtAlpaca hidden={hidden} /> : <Link to="/portfolio"><Hero>{hidden ? HIDDEN : money(BigInt(value), true)}</Hero></Link>}
        <LastDay of={data.portfolio.last_day} asOf={data.as_of} />
      </section>
      {value === null ? null : since === null ? <p className="plain">{sinceStart}</p>
        : <div className="legend"><span className="lg c-lime"><i className="ln" /><b {...(since < 0 && { className: 'c-coral' })}>{sinceStart}</b></span>{buyAndHold && <span className="lg"><i className="ln dash" />{`Buy & hold\u00a0 ${buyAndHold}`}</span>}</div>}
      {data.equity.pentad_cents.length > 1 && <AreaChart values={data.equity.pentad_cents} compare={data.equity.benchmark_cents} label={`Value over time: ${sinceStart}. Buy and hold ${buyAndHold ?? 'not known'}.`}
        times={dayWords(data.equity.days, data.as_of)} say={cents => (hidden ? HIDDEN : money(BigInt(cents)))} around={picture => <Link className="chart" to="/scorecard" aria-label="Scorecard">{picture}</Link>} />}
      <RunRow run={data.run} asOf={data.as_of} />
      {data.run?.practice && <Short line="Practice evening: nothing to approve" more={<p>{PRACTICE}</p>} />}
      <ProposalCard proposals={data.proposals} />
      <SinceLast />
      <Lists data={data} />
    </>
  );
};

export const Today = () => (
  <Screen<Data> id="01-today" prices={d => d.watchlist.map(w => w.symbol)} live={d => d.watchlist.map(w => w.symbol)} path="/api/today" loading={<Skeleton blocks={[[84, 9], [20, 9], [90, 9], [20, 9], [71, 22], [280, 12, 'wide'], [64, 73, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
