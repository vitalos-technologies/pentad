import type { Menu as Data } from '@pentad/shared/schemas';
import { Icon, type IconName } from '../components/icon.tsx';
import { ArrowButton, Chevron, Heading } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { assetPath } from '../routes.ts';

const TILES = [
  ['Discover', '/discover', 'compass', 'c-lime'], ['Watchlist', '/watchlist', 'star', 'c-purple'],
  ['Market news', '/news', 'newspaper', 'c-amber'], ['Calendar', '/calendar', 'calendar-days', 'c-cyan'],
] as const satisfies readonly [string, string, IconName, string][];

const RUN: Record<NonNullable<Data['run_status']>, readonly [text: string, tone: string, icon?: IconName]> = {
  scheduled: ['Scheduled', 'muted'], running: ['Running', 'c-lime'], complete: ['Complete', 'c-mint', 'check'], degraded: ['Incomplete', 'c-amber'], failed: ['Failed', 'c-coral'],
};

/** The links work with or without an answer; only the figures wait for one. */
const Body = ({ data }: { data: Data | null }) => {
  const amount = useAmount();
  const [run, look, icon] = RUN[data?.run_status ?? 'scheduled'];
  return (
    <>
      {data && (
        <Link className="card cta wallet" to="/portfolio">
          <span className="wallet-ic c-lime"><Icon name="wallet" size={38} weight={1.8} /></span><i className="vr" />
          <div className="cta-text"><div className="cta-sub">{data.mode === 'paper' ? 'Paper portfolio' : 'Portfolio'}</div><div className="wallet-num">{data.value_cents === null ? 'Not known yet' : amount(data.value_cents)}</div></div>
          <ArrowButton />
        </Link>
      )}
      <Heading>Markets</Heading>
      <div className="grid2">{TILES.map(([label, to, name, colour]) => <Link key={to} className="card mtile" to={to}><span className={colour}><Icon name={name} size={28} /></span><b>{label}</b></Link>)}</div>
      <Heading>Activity</Heading>
      <div className="card mlist">
        <Link className="mrow" to="/notifications"><Icon name="bell" size={24} /><b>Notifications</b>{data && data.unread > 0 && <span className="badge">{data.unread}</span>}<Chevron /></Link>
        <Link className="mrow" to={data?.alerts_symbol ? assetPath(data.alerts_symbol, '/alert') : '/discover'}><Icon name="bell-plus" size={24} /><b>Price alerts</b><Chevron /></Link>
        <Link className="mrow" to="/orders"><Icon name="clock" size={24} /><b>Order history</b><Chevron /></Link>
        <Link className="mrow" to="/runs/latest"><Icon name="agents" size={24} /><b>Daily run</b>{data && <span className={`mright ${look}`}>{icon && <Icon name={icon} size={18} weight={2.6} />}{run}</span>}<Chevron /></Link>
      </div>
      <Link className="card mlist single mrow" to="/agents"><span className="c-mint"><Icon name="shield-check" size={24} /></span><b>Risk controls</b>{data?.live_locked && <span className="muted mright"><Icon name="lock" size={17} />Live locked</span>}<Chevron /></Link>
    </>
  );
};

export const Menu = () => (
  <Screen<Data> id="02-menu" prices path="/api/menu" back={{ label: 'Today', to: '/' }} title={{ text: 'Menu' }} loading={<><Skeleton blocks={[[72, 5]]} /><Body data={null} /></>} without={<Body data={null} />}>
    {data => <Body data={data} />}
  </Screen>
);
