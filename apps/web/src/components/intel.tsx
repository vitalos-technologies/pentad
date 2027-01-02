// What the screens of the Intelligence Engine are made of (docs/36-intelligence.md): a reading, a statement with what it rests on, a risk or an
// opportunity, and a row of the feed. A reading that is missing says so and why, and is never a zero (INT-031).
import { useState, type ReactNode } from 'react';
import type { FeedItem, Finding, Reading, Report, SectorRow, Statement } from '@pentad/shared/schemas';
import { directionText, FEED_WORDS, FRESHNESS_WORDS, isSigned, LEVEL_WORDS, NO_READING, OVERALL_HELP, READING_HELP, READING_WORDS, readingText, signed, STATEMENT_WORDS } from '@pentad/shared/intel-words';
import { ukClock, ukDay, ukDaysAhead } from '@pentad/core/format';
import { Link, secure } from '../router.tsx';
import { intelPath } from '../routes.ts';
import { Icon, type IconName } from './icon.tsx';
import { Chevron, tone } from './parts.tsx';
import { Short } from './short.tsx';

/** "21:30" on the day itself, and the day of anything older. */
export const at = (iso: string, asOf: string): string => (ukDaysAhead(iso, asOf) === 0 ? ukClock(iso) : ukDay(iso, asOf));
/** The same where the zone has to be said: "21:30 UK", "27 Dec". */
export const atUk = (iso: string, asOf: string): string => `${at(iso, asOf)}${ukDaysAhead(iso, asOf) === 0 ? ' UK' : ''}`;

export const Points = ({ value }: { value: number | null }) => (value === null ? <span className="none">{NO_READING}</span> : <b className={`num ${tone(Math.round(value))}`}>{signed(value)}</b>);

const ARROWS: Record<NonNullable<SectorRow['direction']>, readonly [IconName, string]> = { improving: ['trending-up', 'c-mint'], stable: ['arrow-right', ''], deteriorating: ['trending-up', 'c-coral flip'], mixed: ['arrow-up-down', ''] };
/** Where a reading is going. More news is neither good nor bad, so there it has no colour. */
export function Way({ direction, reading = 'overall' }: Partial<Pick<Reading, 'direction' | 'reading'>>) {
  if (!direction) return null;
  const [icon, look] = ARROWS[direction];
  return <span className={`way ${reading === 'momentum' ? look.replace(/c-\w+/, '') : look}`}><Icon name={icon} size={15} weight={2.4} />{directionText({ reading, direction })}</span>;
}

/** Where a reading stands between -100 and +100, out from the middle. The figure beside it says the same. */
export const Scale = ({ value }: { value: number }) => <span className="scale" aria-hidden="true"><i className={value < 0 ? 'down' : 'up'} style={{ width: `${Math.min(100, Math.abs(value)) / 2}%` }} /></span>;

/** The reading a screen is about, and under it how much evidence there is, how old it is and when it was worked out. For the whole market `read` stands there instead: how many names have a reading. */
export function Overall({ readings, asOf, read, children }: { readings: readonly Reading[]; asOf: string; read?: string; children?: ReactNode }) {
  const r = readings.find(x => x.reading === 'overall'), evidence = readings.find(x => x.reading === 'confidence');
  if (!r) return null;
  return (
    <section className="card intel-top wide">
      <Short line={READING_WORDS.overall} more={<><p>{read ? OVERALL_HELP.market : OVERALL_HELP.what}</p><p>{OVERALL_HELP.read}</p><p>{read ? OVERALL_HELP.made : READING_HELP.overall}</p><p>{OVERALL_HELP.limit}</p>{!read && <p><b>Evidence</b> {READING_HELP.confidence}</p>}</>} />
      {r.value === null ? <><p className="it-none">{NO_READING}</p><p className="sub wraps said">{r.why}</p></> : <><div className="it-row"><b className={`it-num ${tone(Math.round(r.value))}`}>{signed(r.value)}</b><Way {...r} /></div><Scale value={r.value} /></>}
      <div className="stats3 it-stats">
        <div><b>{read ?? (evidence ? readingText(evidence) : NO_READING)}</b><span>{read ? 'Stocks' : 'Evidence'}</span></div><i className="vr" />
        <div><b>{FRESHNESS_WORDS[r.freshness]}</b><span>Newest</span></div><i className="vr" />
        <div><b>{r.at ? at(r.at, asOf) : 'Not yet'}</b><span>Worked out</span></div>
      </div>
      {children}
    </section>
  );
}

function ReadingRow({ of: r, asOf }: { of: Reading; asOf: string }) {
  const [open, turn] = useState(false), text = readingText(r), none = text === NO_READING;
  return (
    <li className="rd">
      <button type="button" className="rd-top" aria-expanded={open} onClick={() => turn(!open)}>
        <span className="rd-main"><b>{READING_WORDS[r.reading]}</b>{none ? <span className="sub wraps said">{r.why}</span> : r.direction !== 'stable' && <Way {...r} />}</span>
        {isSigned(r.reading) && r.value !== null && <Scale value={r.value} />}
        {none ? <span className="none">{text}</span> : <b className={`num ${isSigned(r.reading) ? tone(Math.round(r.value!)) : ''}`}>{text}</b>}
        <Icon name="chevron-down" size={17} weight={2.4} />
      </button>
      {open && (
        <div className="rd-more">
          <p>{READING_HELP[r.reading]}</p>
          {(r.parts.length > 0 || r.direction) && <dl>{[...(r.direction ? [{ label: 'In three days', value: directionText(r)! }] : []), ...r.parts].map(p => <div key={p.label}><dt>{p.label}</dt><dd className={/^\+/.test(p.value) ? 'pos' : /^\u2212/.test(p.value) ? 'neg' : ''}>{p.value}</dd></div>)}</dl>}
          <p className="sub wraps">{`Newest evidence: ${FRESHNESS_WORDS[r.freshness].toLowerCase()}${r.at ? ` · worked out ${atUk(r.at, asOf)}` : ''}`}</p>
        </div>
      )}
    </li>
  );
}
/** All but the overall reading and its evidence, which stand above. */
export const Readings = ({ of, asOf }: { of: readonly Reading[]; asOf: string }) => <ul className="card rds wide">{of.filter(r => r.reading !== 'overall' && r.reading !== 'confidence').map(r => <ReadingRow key={r.reading} of={r} asOf={asOf} />)}</ul>;

/** The story or the filing itself, in a window of its own. */
const Out = ({ url, what }: { url: string | null; what: string }) => (url && secure(url) ? <a className="out" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Source: ${what}`}><Icon name="arrow-up-right" size={18} weight={2.2} /></a> : null);

const KINDS: Record<Statement['kind'], IconName> = { fact: 'circle-check', worked_out: 'chart-no-axes-column', reading: 'chat', unconfirmed: 'info', gap: 'circle-minus' };
/** One statement of the analyst's: what kind it is, and one tap away what it rests on (INT-040). */
function Said({ of: { kind, text, items } }: { of: Statement }) {
  const [open, turn] = useState(false), n = items.length;
  const body = <><span className="said">{text}</span><span className={`stm-kind ${kind}`}><Icon name={KINDS[kind]} size={14} weight={2.2} />{STATEMENT_WORDS[kind]}{n > 0 && <span className="stm-n">{n > 1 && `${n} sources`}<Icon name={open ? 'x' : 'chevron-down'} size={14} weight={2.4} /></span>}</span></>;
  return (
    <li className="stm">
      {n > 0 ? <button type="button" aria-expanded={open} onClick={() => turn(!open)}>{body}</button> : <div>{body}</div>}
      {open && <ul className="rests">{items.map(i => <li key={i.label}><span><span className="said">{i.label}</span><span className="sub wraps">{i.source}</span></span><Out url={i.url} what={i.label} /></li>)}</ul>}
    </li>
  );
}
export const Statements = ({ of }: { of: readonly Statement[] }) => <ul className="stms">{of.map(s => <Said key={s.text} of={s} />)}</ul>;

/** A heading that opens what stands under it. */
export function Fold({ title, icon, colour = '', right, open: first = false, children }: { title: string; icon: IconName; colour?: string; right?: ReactNode; open?: boolean; children: ReactNode }) {
  const [open, turn] = useState(first);
  return (
    <section className="fold">
      <h3><button type="button" aria-expanded={open} onClick={() => turn(!open)}><span className={`fold-ic ${colour}`}><Icon name={icon} size={20} /></span><span className="fold-t">{title}</span>{right}<Icon name="chevron-down" size={18} weight={2.4} /></button></h3>
      {open && <div className="fold-in">{children}</div>}
    </section>
  );
}

const SECTIONS: readonly (readonly [key: Exclude<keyof Report, 'at' | 'dropped' | 'summary'>, title: string, icon: IconName, colour?: string])[] = [
  ['changed', 'What changed', 'zap'], ['bull', 'Bull case', 'trending-up', 'c-mint'], ['bear', 'Bear case', 'trending-up', 'c-coral flip'], ['risks', 'Key risks', 'triangle-alert', 'c-amber'], ['ahead', 'Coming up', 'calendar'], ['portfolio', 'What it means for you', 'briefcase'],
  ['matters', 'Why it matters', 'info'], ['reaction', 'How the market took it', 'chart-no-axes-column'], ['against', 'What disagrees', 'arrow-left-right'], ['watch', 'What to watch', 'eye'], ['gaps', 'What is not known', 'circle-minus'],
];
/** So many parts stand there at first, the last of them what it means for the Owner. */
const FIRST = 6;
/** What the analyst chose, part by part. A part with nothing in it isn't there. `all`: every part, open. */
export function Parts({ of, all = false }: { of: Report; all?: boolean }) {
  const [more, show] = useState(all), written = SECTIONS.filter(([key]) => of[key].length > 0), shown = more ? written : written.filter(s => SECTIONS.indexOf(s) < FIRST);
  return (
    <div className="card folds wide">
      {shown.map(([key, title, icon, colour]) => <Fold key={key} title={title} icon={icon} open={all || key === 'changed'} {...(colour && { colour })}><Statements of={of[key]} /></Fold>)}
      {shown.length < written.length && <button type="button" className="folds-more" aria-label={`${written.length - shown.length} more parts of the report`} onClick={() => show(true)}>{`${written.length - shown.length} more`}</button>}
    </div>
  );
}
export const BY = <><p>Claude, an AI, got a numbered list of facts from Pentad and chose the ones that matter. Pentad’s own code then wrote every sentence. Tap one to see the facts behind it.</p><p>What speaks against it and what isn’t known always stand here, whatever the AI chose.</p></>;
/** Who chose and who wrote, when, and how many choices weren't allowed (ADR-044). */
export const Written = ({ of, asOf }: { of: Report; asOf: string }) => <Short look="written" line={`AI chose, code wrote · ${atUk(of.at, asOf)}${of.dropped > 0 ? ` · ${of.dropped} left out` : ''}`} more={BY} />;

export const Level = ({ level }: { level: NonNullable<Finding['level']> }) => <span className={`lvl ${level}`}>{LEVEL_WORDS[level]}</span>;
/** What a finding has at its right: a risk its level, an opportunity its strength. */
export const Weight = ({ of: f }: { of: Finding }) => (f.level ? <Level level={f.level} /> : <span className="lvl"><b>{f.strength}</b> of 100</span>);
/** That nothing is open is only said after somebody has looked. */
export const calm = (lookedAt: string | null, words: string): string => (lookedAt === null ? 'Not known yet.' : words);
export const FINDING_LOOK = { risk: ['triangle-alert', 'red'], opportunity: ['trending-up', 'green'] } as const;

const FEED_LOOK: Record<FeedItem['kind'], IconName> = { story: 'newspaper', event: 'zap', insider: 'user-round', reading: 'radar', risk: 'triangle-alert', opportunity: 'trending-up', macro: 'landmark', report: 'file-text' };
const TONES = { good: 'green', bad: 'red', neither: '' } as const, TONE_WORDS = { good: 'Good', bad: 'Bad', neither: '' } as const;
/** One row of the feed. It opens the name's page, except on that page itself (`here`), and the arrow opens the story or the filing. */
export function FeedRow({ of: f, asOf, here = false }: { of: FeedItem; asOf: string; here?: boolean }) {
  const body = (
    <>
      <span className={`fd-ic ${TONES[f.tone]}`}><Icon name={FEED_LOOK[f.kind]} size={19} /><span className="unseen">{`${FEED_WORDS[f.kind]}${f.tone === 'neither' ? '' : `, ${TONE_WORDS[f.tone].toLowerCase()}`}`}</span></span>
      <span className="fd-main"><span className="said">{!here && f.symbol && <b>{f.symbol} </b>}{f.line}</span>{f.more && <span className="fd-more said">{f.more}</span>}<span className="sub wraps">{`${at(f.at, asOf)} · ${f.source}${f.inferred ? ' · inferred' : ''}`}</span></span>
    </>
  );
  return <div className="fd">{!here && f.symbol ? <Link className="fd-go" to={intelPath(f.symbol)}>{body}</Link> : <div className="fd-go">{body}</div>}{f.url ? <Out url={f.url} what={f.line} /> : !here && f.symbol && <span className="fd-end"><Chevron /></span>}</div>;
}
