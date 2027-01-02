import type { Graphic } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { Icon } from './icon.tsx';

// The pictures in an article. Code chose them and filled them in from the article's own facts, and every one can be read as text. A rate that rises is neither good nor bad, so no arrow is mint or coral.
const WAYS = { up: 'up', down: 'down', same: 'unchanged' } as const;

const Inside = ({ g, asOf }: { g: Graphic; asOf: string }) => {
  if (g.is === 'big') return <div className="ag-big"><p><b>{g.figure}</b><span>{g.label}</span></p>{g.than.length > 0 && <ul>{g.than.map(t => <li key={t.label}><span>{t.label}</span><b>{t.text}</b></li>)}</ul>}</div>;
  if (g.is === 'pair') {
    return (
      <table className="ag-pair">
        <thead><tr><td /><th scope="col">{g.before}</th><th scope="col">{g.now}</th></tr></thead>
        <tbody>{g.rows.map(r => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.before}</td><td><b>{r.now}</b><span className={`ag-way ${r.way}`}><Icon name="arrow-right" size={13} weight={2.4} /><span className="unseen">{WAYS[r.way]}</span></span></td></tr>)}</tbody>
      </table>
    );
  }
  if (g.is === 'bars') {
    const most = Math.max(...g.rows.map(r => Math.abs(r.value)), 0.01);
    return <ul className="ag-bars">{g.rows.map((r, k) => <li key={`${r.label} ${k}`} className={k === g.rows.length - 1 ? 'last' : ''}><span>{r.label}</span><i aria-hidden="true"><s style={{ width: `${Math.max(2, (Math.abs(r.value) / most) * 100)}%` }} /></i><b>{r.text}</b></li>)}</ul>;
  }
  return <ul className="ag-days">{g.rows.map(r => <li key={`${r.at} ${r.what}`}><b>{r.what}</b><span>{ukWhen(r.at, asOf)}</span></li>)}</ul>;
};

export const ArticleGraphic = ({ g, asOf }: { g: Graphic; asOf: string }) => (
  <figure className="card artpic">
    <figcaption>{g.title}</figcaption>
    <Inside g={g} asOf={asOf} />
    <p className="ag-from">{g.source}</p>
  </figure>
);
