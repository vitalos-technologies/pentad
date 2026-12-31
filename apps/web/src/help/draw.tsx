// Draws an article. Its text has a few marks, and nothing else is read as one (design/screens/50-help.md):
//   ## a heading · 1. a step · - a point · | a | what it means | · ! a warning · [[name]] a picture · **a name in the app** · __a word that counts__ · [words](an article, or /a-screen)
import type { ReactNode } from 'react';
import { AgentIcon, AGENTS, CallPill, Checks, Signals, type Agent } from '../components/parts.tsx';
import { Link } from '../router.tsx';
import { orderState } from '../words.ts';
import { articlePath } from './articles.ts';
import { F, ON } from './facts.ts';

const STATES = ['checking', 'queued', 'partly_filled', 'filled', 'cancelling', 'cancelled', 'expired', 'rejected'] as const;
/** The pictures are the app's own parts, so they can't look other than the app does. */
const PICTURES: Record<string, () => ReactNode> = {
  signals: () => <div className="card help-pic" role="img" aria-label="F plus, S equal, T minus"><Signals signals={{ F: '+', S: '=', T: '-' }} /></div>,
  calls: () => <div className="card help-pic"><CallPill call="buy" /><CallPill call="hold" /><CallPill call="sell" /></div>,
  agents: () => <div className="card aglist">{(Object.keys(AGENTS) as Agent[]).map(a => { const kind = a === 'technicals' || a === 'risk' ? 'Code' : 'AI'; return <div key={a} className="ag-row"><AgentIcon agent={a} size={28} /><div className="row-main"><div className="ag-title">{AGENTS[a].name}</div>{a === 'sentiment' && !ON.news && <div className="sub">Not in use</div>}</div><span className={`kind ${kind.toLowerCase()}`}>{kind}</span></div>; })}</div>,
  checks: () => <Checks checks={[
    { key: 'position_limit', label: 'Position limit', ok: true, value: `4.0% of ${F.maxPosition}` }, { key: 'stop_loss', label: 'Stop-loss attached', ok: true, value: F.stop }, { key: 'new_trades', label: 'New trades today', ok: true, value: `1 of ${F.tradesADay}` },
    { key: 'daily_loss', label: 'Daily loss', ok: false, value: `${F.dayLoss} reached` }, { key: 'kill_switch', label: 'Kill switch', ok: true, value: 'Off' },
  ]} />,
  orders: () => <div className="card help-pic">{STATES.map(status => { const [label, look] = orderState({ status, filled_qty: '0' } as Parameters<typeof orderState>[0]); return <span key={status} className={`call ${look}`}>{label}</span>; })}</div>,
};
export const pictures = Object.keys(PICTURES);

/** No line ends in the middle of "stop-loss": the joiner after its hyphen is not seen, and nothing breaks there. */
const whole = (text: string): string => text.replaceAll('top-loss', 'top-\u2060loss');
const inline = (text: string): ReactNode[] => text.split(/(\*\*[^*]+\*\*|__[^_]+__|\[[^\]]+\]\([^)]+\))/).map((part, k) => {
  const name = /^(?:\*\*|__)(.+)(?:\*\*|__)$/.exec(part), link = /^\[(.+)\]\((.+)\)$/.exec(part);
  if (name) return <b key={k}>{whole(name[1]!)}</b>;
  return link ? <Link key={k} className="c-lime" to={link[2]!.startsWith('/') ? link[2]! : articlePath(link[2]!)}>{whole(link[1]!)}</Link> : whole(part);
});

type Kind = 'h' | 'ol' | 'ul' | 'dl' | 'warn' | 'pic' | 'p';
const MARKS: readonly (readonly [Kind, RegExp])[] = [['h', /^## /], ['ol', /^\d+\. /], ['ul', /^- /], ['dl', /^\| ?/], ['warn', /^! /], ['pic', /^\[\[(?=\w+\]\])/]];
/** The lines of a text, those of one kind that follow each other as one block. */
export function blocks(text: string): { kind: Kind; lines: string[] }[] {
  const out: { kind: Kind; lines: string[] }[] = [];
  let open = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) { open = false; continue; }
    const [kind, mark] = MARKS.find(([, re]) => re.test(line)) ?? ['p' as const, /^/], rest = line.replace(mark, ''), last = out.at(-1);
    if (open && last?.kind === kind && ['ol', 'ul', 'dl'].includes(kind)) last.lines.push(rest); else out.push({ kind, lines: [rest] });
    open = true;
  }
  return out;
}
const cells = (line: string): string[] => line.split(/ ?\| /).map(c => c.trim());

const Table = ({ rows }: { rows: string[][] }) => {
  if (rows.some(r => r.length > 2)) {
    const [head, ...body] = rows as [string[], ...string[][]];
    return <table className="card help-table"><thead><tr>{head.map((c, k) => (k ? <th key={k} scope="col">{c}</th> : <td key={k} />))}</tr></thead><tbody>{body.map((r, n) => <tr key={n}>{r.map((c, k) => (k ? <td key={k}>{inline(c)}</td> : <th key={k} scope="row">{inline(c)}</th>))}</tr>)}</tbody></table>;
  }
  const beside = rows.every(([a]) => a!.replace(/\*/g, '').length <= 14);
  return <dl className={`card help-dl ${beside ? 'beside' : ''}`}>{rows.map(([a, b = ''], k) => <div key={k}><dt>{inline(a!)}</dt><dd>{inline(b)}</dd></div>)}</dl>;
};

export const Drawn = ({ text }: { text: string }) => (
  <div className="help-text">{blocks(text).map(({ kind, lines }, n) => {
    if (kind === 'h') return <h2 key={n}>{lines[0]}</h2>;
    if (kind === 'ol' || kind === 'ul') { const List = kind; return <List key={n}>{lines.map((l, k) => <li key={k}>{inline(l)}</li>)}</List>; }
    if (kind === 'dl') return <Table key={n} rows={lines.map(cells)} />;
    if (kind === 'warn') return <p key={n} className="help-warn">{inline(lines[0]!)}</p>;
    if (kind === 'pic') return <div key={n}>{PICTURES[lines[0]!.replace(']]', '')]?.()}</div>;
    return <p key={n}>{inline(lines[0]!)}</p>;
  })}</div>
);
