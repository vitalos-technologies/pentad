import type { AlertCentre as Data } from '@pentad/shared/schemas';
import { price, ukWhen } from '@pentad/core/format';
import { Heading, LinkRow, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';
import { assetPath } from '../routes.ts';

type One = Data['alerts'][number];
const DIRECTION = { above: 'rises above', below: 'falls below' } as const;
const FREQUENCY = { once: 'Once', daily: 'Once a day at most', always: 'Once an hour at most' } as const;
const STATE: Record<One['state'], readonly [text: string, tone: string]> = {
  waiting: ['Waiting', 'c-mint'], past: ['Past its price. It tells again after the price has been back and crosses once more', 'c-amber'],
  not_seen: ['No price looked at since it was set', 'c-amber'], went_off: ['Went off, and is over', ''], split: ['Over: the share has split, so this price no longer fits', 'c-amber'],
};
const isOver = (a: One): boolean => a.state === 'went_off' || a.state === 'split';

const Row = ({ a, asOf }: { a: One; asOf: string }) => {
  const [text, tone] = STATE[a.state];
  const row = (
    <>
      <Logo symbol={a.symbol} mark={a.logo} size={33} />
      <div className="row-main">
        <div className="ev-title">{`${a.symbol} ${DIRECTION[a.direction]} ${price(a.target)}`}</div>
        <div className={`sub wraps ${tone}`}>{text}</div>
        <div className="sub wraps">{a.last_fired_at ? `Last went off: ${ukWhen(a.last_fired_at, asOf)} UK` : 'Has not gone off'}</div>
        <div className="sub wraps">{`${FREQUENCY[a.frequency]} · ${a.push ? 'phone and app' : 'app only'}`}</div>
        {!a.covered && !isOver(a) && <div className="sub wraps c-amber">No longer in the list Pentad covers. It still tells.</div>}
      </div>
      {a.last_price !== null && <div className="row-num"><div className="num">{price(a.last_price)}</div>{a.last_price_at !== null && <div className="at">{`${ukWhen(a.last_price_at, asOf).replace('Today, ', '')} UK`}</div>}</div>}
    </>
  );
  // A name that is no longer covered has no screen for a new alert, only for those still set.
  return <li>{a.covered || !isOver(a) ? <Link className="row tall" to={assetPath(a.symbol, '/alert')}>{row}</Link> : <div className="row tall">{row}</div>}</li>;
};

const Ready = ({ data: { alerts, most, as_of } }: { data: Data }) => {
  const set = alerts.filter(a => !isOver(a)), over = alerts.filter(isOver);
  const list = (of: One[]) => <ul className="card list wide">{of.map(a => <Row key={a.id} a={a} asOf={as_of} />)}</ul>;
  return (
    <>
      <Heading right={<span className="muted">{`${set.length} of ${most} at most`}</span>}>Set</Heading>
      {set.length > 0 ? list(set) : <p className="plain">No price alert is set. A name&rsquo;s own screen has the bell for it.</p>}
      {over.length > 0 && <><Heading>Over</Heading>{list(over)}</>}
      <LinkRow to="/discover" icon="search" label="Find a name to set one" />
    </>
  );
};

/** Screen 41 (APP-241). An alert is set and removed on the screen of its name. */
export const AlertCentre = () => (
  <Screen<Data> id="41-alert-centre" path="/api/alerts/all" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Alert centre' }} loading={<Skeleton blocks={[[22, 20], [186, 9, 'wide'], [22, 20], [93, 9, 'wide'], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
