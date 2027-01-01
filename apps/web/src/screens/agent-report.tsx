import { useEffect } from 'react';
import type { AgentReport as Data, ResearchCheck } from '@pentad/shared/schemas';
import { plainPct, price, signedPct, ukDay, ukWhen } from '@pentad/core/format';
import { AgentIcon, AGENTS, CallPill, Credit, Heading, KeyValues, LinkRow, Logo, Whole } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { showPart } from '../router.tsx';
import { apiPath, assetPath, researchPath, runPath } from '../routes.ts';
import { VERDICT_TONES } from '../words.ts';

type Read = Data['fundamentals'];
type Had = NonNullable<Read['had']>;
/** A stored figure as the app writes them: a day in words, a true minus. */
const written = (value: string, asOf: string): string => (/^\d{4}-\d\d-\d\d$/.test(value) ? ukDay(value, asOf) : value.replace(/(?<![\w–-])-(?=\$?\d)/g, '\u2212'));
/** Up is mint and down is coral, as everywhere (APP-009). Only for a value that is one figure: "−$0.10 against an estimate of −$0.20" is a loss and good news. */
const moved = (value: string): string => { const sign = /^([+\u2212-])\$?\d[\d.,]*%?(?: \w+){0,2}$/.exec(value)?.[1]; return sign === undefined ? '' : sign === '+' ? 'pos' : 'neg'; };
const list = (checks: readonly ResearchCheck[]): string => checks.map(c => AGENTS[c].name).join(', ');

const Verdict = ({ check, of: v, asOf }: { check: ResearchCheck; of: Read['verdict']; asOf: string }) => (
  <div className="rs">
    <AgentIcon agent={check} size={28} />
    <div>
      <h2 className="rs-top"><b>{AGENTS[check].name}</b><b className={VERDICT_TONES[v.state]}>{v.label}</b></h2>
      {v.bullish_bps !== null && <div className="bar" aria-hidden="true"><i style={{ width: `${v.bullish_bps / 100}%` }} /></div>}
      <p>{v.text}{v.unchanged_since && ` Unchanged since ${ukDay(v.unchanged_since, asOf)}.`}</p>
    </div>
  </div>
);

/** What it read, those its verdict rests on or the others. A headline is a stranger's: plain text and no link. */
const Items = ({ had, used, asOf }: { had: Had; used: boolean; asOf: string }) => {
  const facts = had.facts.filter(f => f.used === used), stories = had.stories.filter(s => s.used === used);
  if (facts.length + stories.length === 0) return null;
  return (
    <>
      <h3 className="had-title">{used ? 'The verdict rests on' : 'Also in front of it'}</h3>
      <ul className="had">
        {facts.map(f => <li key={f.id}><span className="had-main">{f.label}<small>{[f.period, f.source, f.date && ukDay(f.date, asOf)].filter(Boolean).join(' · ')}</small></span><b className={moved(f.value)}><Whole>{written(f.value, asOf)}</Whole></b></li>)}
        {stories.map(s => <li key={s.id}><span className="had-main">{s.headline}<small>{`${s.source} · ${ukWhen(s.published_at, asOf)} UK${s.read_as ? ` · read as ${s.read_as}` : ''}`}</small></span></li>)}
      </ul>
    </>
  );
};

const Reading = ({ check, of: { verdict, from, had }, asOf }: { check: ResearchCheck; of: Read; asOf: string }) => (
  <section id={check} className="card research wide">
    <Verdict check={check} of={verdict} asOf={asOf} />
    {from !== null && <p className="had-note">{`From ${ukDay(from, asOf)}, with what it had on that day.`}</p>}
    {had && <><Items had={had} used asOf={asOf} /><Items had={had} used={false} asOf={asOf} /></>}
    {had && had.missing.length > 0 && <p className="had-note">{`Not there: ${had.missing.join(', ')}.`}</p>}
    
  </section>
);

const Ready = ({ data: { symbol, run, signs, technicals: t, manager: m, as_of, ...data } }: { data: Data }) => {
  useEffect(() => showPart(), []); // the part a reason on Proposals or Asset detail rests on (APP-266)
  const points = ([['Positive', signs.plus, 'c-mint'], ['Neutral', signs.equal, 'muted'], ['Negative', signs.minus, 'c-coral'], ['No verdict', signs.none, 'muted']] as const).filter(([, checks]) => checks.length > 0);
  const measured = ([
    ['Against the 200-day average', t.above_bps === null ? null : signedPct(BigInt(t.above_bps), 1)], ['200-day average', t.average === null ? null : price(t.average)], ['Weeks it has risen', t.rising_weeks === null ? null : String(t.rising_weeks)],
  ] as const).flatMap(([label, value]) => (value === null ? [] : [[label, value] as const]));
  const lost = [
    ...(['fundamentals', 'sentiment'] as const).flatMap(c => (!data[c].had && data[c].verdict.state !== 'none' ? [`What ${AGENTS[c].name} had in front of it.`] : [])),
    ...(m && !m.reason ? ["The portfolio manager's reason."] : []),
  ];
  return (
    <>
      <div className="ident big"><Logo symbol={symbol} mark={data.logo} size={40} /><div className="ident-main"><div className="ident-name xl">{data.name}</div><div className="sub xl">{`${symbol} · ${ukDay(run.date, as_of)}`}</div></div>{m && <CallPill call={m.call} />}</div>
      {run.practice && <Short line="Practice evening: nothing to approve" more={<p>Real prices, a pretend account.</p>} />}
      <Heading right={signs.plus.length > 0 && signs.minus.length > 0 && <b className="c-amber">They disagree</b>}>The three checks</Heading>
      <KeyValues rows={points.map(([label, checks, look]) => [label, list(checks), look])} />
      <div className="reads">
        <Reading check="fundamentals" of={data.fundamentals} asOf={as_of} />
        <Reading check="sentiment" of={data.sentiment} asOf={as_of} />
        <section id="technicals" className="card research wide">
          <Verdict check="technicals" of={t.verdict} asOf={as_of} />
          {measured.length > 0 && <ul className="had">{measured.map(([label, value]) => <li key={label}><span className="had-main">{label}</span><b className={moved(value)}>{value}</b></li>)}</ul>}
        </section>
        <section id="manager" className="card research wide">
          <div className="rs"><AgentIcon agent="manager" size={28} /><div>
            <h2 className="rs-top"><b>{AGENTS.manager.name}</b>{m && m.weight_bps !== null && <b>{`${plainPct(BigInt(m.weight_bps))} of portfolio`}</b>}</h2>
            {(m === null || m.reason) && <p>{m === null ? 'It made no call on this stock or coin.' : m.reason}</p>}
            {m?.note && <p>{m.note}</p>}
          </div></div>
        </section>
      </div>
      {lost.length > 0 && <Short line="Not everything is stored" more={<ul>{lost.map(l => <li key={l}>{l}</li>)}</ul>} />}
      <LinkRow to={assetPath(symbol)} icon="trending-up" label={`${symbol} today`} />
      <LinkRow to={runPath(run.id)} icon="agents" label="Daily run" />
      <Credit of={data.credit} />
    </>
  );
};

/** Screen 33 (APP-233): one name in one evening, as it was stored then. */
export const AgentReport = ({ run, symbol }: { run: string; symbol: string }) => (
  <Screen<Data> id="33-agent-report" path={apiPath('research', symbol, `?run=${encodeURIComponent(run)}`)} back={{ label: 'Research centre', to: researchPath(run) }} title={{ text: 'Agent report' }} missing="There is no report on it from that evening." loading={<Skeleton blocks={[[44, 12], [23, 20], [60, 9], [125, 14, 'wide'], [125, 12, 'wide'], [165, 12, 'wide'], [70, 12, 'wide'], [44, 12], [44, 12]]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
