import { useState } from 'react';
import type { Today as Data } from '@pentad/shared/schemas';
import { money, plainPct, price, signedPct, ukClock, ukWhen } from '@pentad/core/format';
import { useApi } from '../api.ts';
import { AreaChart } from '../components/area-chart.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { CallPill, Cta, Logo, Signals } from '../components/parts.tsx';
import { Frame, TabHeader } from '../components/shell.tsx';
import { Link } from '../router.tsx';

const HIDDEN_KEY = 'pentad:hide-amounts';
const HIDDEN = '••••';

/** Whether money is hidden on this device (design/states.md). A phone that refuses storage simply forgets. */
function useHidden(): [boolean, () => void] {
  const [hidden, set] = useState(() => { try { return localStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; } });
  return [hidden, () => { set(!hidden); try { localStorage.setItem(HIDDEN_KEY, hidden ? '0' : '1'); } catch { /* see above */ } }];
}

type Run = NonNullable<Data['run']>;
const RUN: Record<Run['status'], { icon: IconName; tone: string; text: (r: Run) => string }> = {
  scheduled: { icon: 'clock', tone: 'muted', text: () => 'Next run today, 21:15 UK' },
  running: { icon: 'clock', tone: 'c-lime', text: r => `Researching: ${r.done} of ${r.total}` },
  complete: { icon: 'circle-check', tone: 'c-mint', text: r => `${r.done} of ${r.total} researched` },
  degraded: { icon: 'info', tone: 'c-amber', text: r => `${r.done} of ${r.total} researched` },
  failed: { icon: 'circle-x', tone: 'c-coral', text: () => 'Last run failed' },
};

const RunRow = ({ run, asOf }: { run: Data['run']; asOf: string }) => {
  if (!run) return <p className="runrow muted">The first run is tonight at 21:15 UK.</p>;
  const { icon, tone, text } = RUN[run.status];
  return (
    <Link className="runrow" to="/runs/latest">
      <span className={tone}><Icon name={icon} /></span><b className={run.status === 'failed' ? tone : undefined}>{text(run)}</b>
      {run.finished_at && <span className="muted">{ukWhen(run.finished_at, asOf)}</span>}
    </Link>
  );
};

const ProposalCard = ({ proposals: { waiting, first } }: { proposals: Data['proposals'] }) => {
  if (!waiting || !first) return null;
  const what = `${first.side === 'buy' ? 'Buy' : 'Sell'} ${first.symbol}`;
  return <Cta icon="file-text" to="/proposals" title={`${waiting} proposal${waiting === 1 ? '' : 's'} to review`} sub={first.weight_bps === null ? what : `${what} · ${plainPct(BigInt(first.weight_bps))} of portfolio`} />;
};

const Watchlist = ({ items }: { items: Data['watchlist'] }) => (
  <>
    <div className="h2row">
      <Link to="/watchlist"><h2>Watchlist</h2></Link>
      <Link to="/watchlist" className="h2icon" aria-label="Edit watchlist"><Icon name="settings-2" size={24} /></Link>
    </div>
    {items.length === 0 ? <p className="plain">Pin up to five names from Discover.</p> : (
      <div className="card list wide">
        {items.map(w => (
          <Link key={w.symbol} className="row wl" to={w.held ? `/portfolio/${w.symbol}` : `/asset/${w.symbol}`}>
            <Logo symbol={w.symbol} mark={w.logo} />
            <div className="row-main"><div className="tk">{w.symbol}</div><div className="sub">{w.sub}</div></div>
            <Signals signals={w.signals} />
            <div className="row-num"><div className="num">{price(w.price)}</div><div className={`chg ${w.change_bps > 0 ? 'pos' : w.change_bps < 0 ? 'neg' : ''}`}>{signedPct(BigInt(w.change_bps), 1)}</div></div>
            <CallPill call={w.call} />
          </Link>
        ))}
      </div>
    )}
  </>
);

const Ready = ({ data, savedAt }: { data: Data; savedAt: string | null }) => {
  const [hidden, toggle] = useHidden();
  const { value_cents: value, since_start_bps: since, benchmark_bps: benchmark } = data.portfolio;
  const sinceStart = `${signedPct(BigInt(since), 2)} since start`;
  const buyAndHold = signedPct(BigInt(benchmark), 2);
  return (
    <>
      {savedAt && <p className="notice" role="status">{`Offline. Saved at ${ukClock(savedAt)}.`}</p>}
      <section className="pv">
        <div className="pv-top">
          <span className="pv-label"><Link to="/portfolio">Portfolio value</Link><button type="button" className="eye" onClick={toggle} aria-pressed={hidden} aria-label="Hide amounts"><Icon name="eye" size={18} /></button></span>
          {data.sample && <span className="sample">Sample data</span>}
        </div>
        <Link className="hero" to="/portfolio">{hidden ? HIDDEN : money(BigInt(value), true)}</Link>
      </section>
      <div className="legend"><span className="lg c-lime"><i className="ln" /><b>{sinceStart}</b></span><span className="lg"><i className="ln dash" />{`Buy & hold\u00a0 ${buyAndHold}`}</span></div>
      <Link className="chart" to="/scorecard" aria-label="Scorecard"><AreaChart values={data.equity.pentad_cents} compare={data.equity.benchmark_cents} label={`Value over time: ${sinceStart}. Buy and hold ${buyAndHold}.`} /></Link>
      <RunRow run={data.run} asOf={data.as_of} />
      <ProposalCard proposals={data.proposals} />
      <Watchlist items={data.watchlist} />
    </>
  );
};

/** The same blocks at their final sizes, so nothing moves when the data arrives. */
const Loading = () => (
  <div className="skeletons" aria-busy="true" aria-label="Loading">
    <i className="sk value" /><i className="sk line" /><i className="sk graph" /><i className="sk line" /><i className="sk cta-size" /><i className="sk list-size" />
  </div>
);

export function Today() {
  const [loaded, retry] = useApi<Data>('/api/today');
  return (
    <Frame screen="today" tab="today">
      <TabHeader />
      {loaded.state === 'loading' && <Loading />}
      {loaded.state === 'ready' && <Ready data={loaded.data} savedAt={loaded.savedAt} />}
      {loaded.state === 'error' && <div className="notice" role="alert"><p>Could not load. Try again.</p><button type="button" className="btn outline" onClick={retry}>Try again</button></div>}
      {loaded.state === 'signed-out' && <div className="notice" role="alert"><p>You are signed out.</p><button type="button" className="btn primary" onClick={() => window.location.reload()}>Sign in</button></div>}
    </Frame>
  );
}
