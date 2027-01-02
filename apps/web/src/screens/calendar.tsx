import type { Calendar as Data, CalendarEvent } from '@pentad/shared/schemas';
import { ukClock, ukDay, ukLongDay } from '@pentad/core/format';
import { Reason } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { ArrowButton, Chips, Credit, Heading, Logo, Pick, Tile } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { useMarks } from '../marks.ts';
import { Link, useKept, isDay, oneOf } from '../router.tsx';
import { apiPath, namePath } from '../routes.ts';

const FILTERS = { 'All events': null, Earnings: 'earnings', Economy: 'economy' } as const;
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Noon in UTC is the same day in London, in summer and in winter. */
const noon = (day: string): number => Date.parse(`${day}T12:00:00Z`);
const plus = (day: string, days: number): string => new Date(noon(day) + days * 86_400_000).toISOString().slice(0, 10);
const monthName = (key: string): string => `${MONTHS[Number(key.slice(5)) - 1]!} ${key.slice(0, 4)}`;
/** The month shown, half a year either side. */
const monthsAround = (key: string): Record<string, string> => Object.fromEntries(Array.from({ length: 13 }, (_, k) => { const d = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)) - 7 + k, 1)).toISOString().slice(0, 7); return [d, monthName(d)]; }));

const Event = ({ e, on, turn, off, busy }: { e: CalendarEvent; on: boolean; turn: () => void; off: boolean; busy: boolean }) => {
  const body = <><b className="ev-time">{e.at ? ukClock(e.at) : 'Day'}</b>{e.name ? <Logo symbol={e.name.symbol} mark={e.name.logo} /> : <span className="ev-globe"><Icon name="globe" size={26} weight={1.7} /></span>}<div className="row-main"><div className="ev-title">{e.title}</div><div className="sub">{e.note}</div></div></>;
  return (
    <li className="ev-row">
      {e.name ? <Link className="ev-main" to={namePath(e.name)}>{body}</Link> : <div className="ev-main">{body}</div>}
      <button type="button" className={`hit ${on ? 'c-lime' : ''}`} aria-pressed={on} aria-label={`Remind me: ${e.title}`} disabled={off} aria-busy={busy || undefined} onClick={turn}><Icon name="bell" size={22} filled={on} /></button>
    </li>
  );
};

const Ready = ({ data, offline, onWeek }: { data: Data; offline: boolean; onWeek: (day: string) => void }) => {
  const [chosen, choose] = useKept<string | null>('day', null, isDay);
  const [filter, showFilter] = useKept<keyof typeof FILTERS>('filter', 'All events', oneOf(Object.keys(FILTERS)));
  const marks = useMarks(data.as_of, id => apiPath('reminders', id));
  const days = data.days.map(d => ({ ...d, events: d.events.filter(e => !FILTERS[filter] || e.kind === FILTERS[filter]) }));
  const day = days.some(d => d.date === chosen) ? chosen! : data.selected;
  const month = day.slice(0, 7), monday = data.days[0]!.date;
  const at = days.findIndex(d => d.date === day);
  // The day chosen, and the next one that has anything.
  const next = days.slice(at + 1).find(d => d.events.length > 0);
  const listed = [days[at]!, ...(next ? [next] : [])];
  const all = data.days.flatMap(d => d.events);
  const set = data.reminders_set + all.reduce((n, e) => n + Number(marks.is(e.id, e.reminder)) - Number(e.reminder), 0);
  return (
    <>
      <div className="card month">
        <Pick label="Month" options={monthsAround(month)} value={month} onChange={m => onWeek(`${m}-01`)} />
        <button type="button" className="mbtn" aria-label="Week before" onClick={() => onWeek(plus(monday, -7))}><Icon name="chevron-left" size={18} weight={2.4} /></button>
        <button type="button" className="mbtn" aria-label="Week after" onClick={() => onWeek(plus(monday, 7))}><Icon name="chevron-right" size={18} weight={2.4} /></button>
      </div>
      <div className="week" role="group" aria-label="Day">
        {days.map((d, k) => <button key={d.date} type="button" className="day" aria-pressed={d.date === day} onClick={() => choose(d.date)}><span>{DOW[k]}</span> <b>{Number(d.date.slice(8))}</b>{' '}<span className="unseen">{`${ukDay(`${d.date}T12:00:00Z`).split(' ')[1]}${d.events.length ? `, ${d.events.length} event${d.events.length === 1 ? '' : 's'}` : ''}`}</span>{d.events.length > 0 && <i />}</button>)}
      </div>
      <Chips label="Kind" chips={Object.keys(FILTERS) as (keyof typeof FILTERS)[]} value={filter} onChange={showFilter} />
      {days.every(d => d.events.length === 0) ? <p className="plain">Nothing scheduled this week.</p> : listed.map((d, k) => (
        <section key={d.date}>
          <Heading right={k === 0 && <span className="muted">UK time</span>}>{ukLongDay(`${d.date}T12:00:00Z`)}</Heading>
          {d.events.length === 0 ? <p className="plain">Nothing scheduled.</p> : <ul className="card events">{d.events.map(e => <Event key={e.id} e={e} on={marks.is(e.id, e.reminder)} off={marks.busy || offline} busy={marks.at === e.id} turn={() => marks.turn(e.id, !marks.is(e.id, e.reminder))} />)}</ul>}
        </section>
      ))}
      <Reason offline={offline} problem={marks.problem} />
      <Link className="card cta slim" to="/notifications"><Tile icon="bell" size={38} /><div className="cta-text"><div className="cta-title sm">{set === 0 ? 'No reminders set' : `${set} reminder${set === 1 ? '' : 's'} set`}</div></div><ArrowButton /></Link>
      <Credit of={data.credit} />
    </>
  );
};

export const Calendar = () => {
  const [week, show] = useKept<string | null>('week', null, isDay);
  return (
    <Screen<Data> id="08-calendar" about={d => ({ ...d, as_of: null })} path={`/api/calendar${week ? `?week=${week}` : ''}`} back={{ label: 'Market news', to: '/news' }} title={{ text: 'Calendar' }} loading={<Skeleton blocks={[[34, 8], [44, 9], [32, 12], [22, 13], [137, 7], [22, 13], [92, 7], [57, 16]]} />}
      without={week && <button type="button" className="btn outline block" onClick={() => show(null)}>This week</button>}>
      {(data, offline) => <Ready data={data} offline={offline} onWeek={show} />}
    </Screen>
  );
};
