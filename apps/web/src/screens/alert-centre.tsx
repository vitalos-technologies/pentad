import type { AlertCentre as Data } from '@pentad/shared/schemas';
import { price, ukWhen } from '@pentad/core/format';
import { ListSearch } from '../components/day-list.tsx';
import { Icon } from '../components/icon.tsx';
import { Heading, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';
import { go, isSet, Link, useKept } from '../router.tsx';
import { assetPath } from '../routes.ts';

type One = Data['alerts'][number];
const DIRECTION = { above: 'rises above', below: 'falls below' } as const;
const FREQUENCY = { once: 'Once', daily: 'Once a day at most', always: 'Once an hour at most' } as const;
const STATE: Record<One['state'], readonly [text: string, tone: string]> = {
  waiting: ['Waiting', 'c-mint'], past: ['Past its price', 'c-amber'],
  not_seen: ['No price looked at yet', 'c-amber'], went_off: ['Went off', ''], split: ['Over: the share has split', 'c-amber'],
};
const isOver = (a: One): boolean => a.state === 'went_off' || a.state === 'split';

const Row = ({ a, asOf }: { a: One; asOf: string }) => {
  const [text, tone] = STATE[a.state];
  const row = (
    <>
      <Logo symbol={a.symbol} mark={a.logo} size={33} />
      <div className="row-main">
        <div className="ev-title">{`${a.symbol} ${DIRECTION[a.direction]} ${price(a.target)}`}</div>
        {!(a.state === 'went_off' && a.last_fired_at) && <div className={`sub wraps ${tone}`}>{text}</div>}
        {a.last_fired_at && <div className="sub wraps">{`Went off: ${ukWhen(a.last_fired_at, asOf)} UK`}</div>}
        <div className="sub wraps">{`${FREQUENCY[a.frequency]} · ${a.push ? 'phone and app' : 'app only'}`}</div>
        {!a.covered && !isOver(a) && <div className="sub wraps c-amber">Left the list. It still tells.</div>}
      </div>
      {a.last_price !== null && <div className="row-num"><div className="num">{price(a.last_price)}</div>{a.last_price_at !== null && <div className="at">{`${ukWhen(a.last_price_at, asOf).replace('Today, ', '')} UK`}</div>}</div>}
    </>
  );
  // A name that is no longer covered has no screen for a new alert, only for those still set.
  return <li>{a.covered || !isOver(a) ? <Link className="row tall" to={assetPath(a.symbol, '/alert')}>{row}</Link> : <div className="row tall">{row}</div>}</li>;
};

/** Which name comes first: the form itself is about one name. */
const NewAlert = () => {
  const [asks, ask] = useKept('asks', false, isSet); // open again after a look at a name's form
  return asks ? <><Heading>New alert</Heading><ListSearch label="Stock, coin or ticker" value="" focus remember onChange={symbol => go(assetPath(symbol, '/alert'))} /></>
    : <button type="button" className="btn outline block" onClick={() => ask(true)}><Icon name="bell-plus" size={20} />New alert</button>;
};

const Ready = ({ data: { alerts, most, as_of } }: { data: Data }) => {
  const set = alerts.filter(a => !isOver(a)), over = alerts.filter(isOver);
  const list = (of: One[]) => <ul className="card list wide">{of.map(a => <Row key={a.id} a={a} asOf={as_of} />)}</ul>;
  return (
    <>
      <Heading beside={set.some(a => a.state === 'past') && <More about="an alert past its price"><p>It has told you already. It tells you again only after the price has gone back and crosses your mark once more.</p></More>} right={<span className="muted">{`${set.length} of ${most}`}</span>}>Set</Heading>
      {set.length > 0 ? list(set) : <p className="plain">No price alert is set.</p>}
      {over.length > 0 && <><Heading>Over</Heading>{list(over)}</>}
      <NewAlert />
    </>
  );
};

/** Screen 41 (APP-241). An alert is set and removed on the screen of its name. */
export const AlertCentre = () => (
  <Screen<Data> id="41-alert-centre" path="/api/alerts/all" back={{ label: 'Menu', to: '/menu' }} title={{ text: 'Alert centre' }} loading={<Skeleton blocks={[[22, 20], [161, 9, 'wide'], [22, 20], [76, 9, 'wide'], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
