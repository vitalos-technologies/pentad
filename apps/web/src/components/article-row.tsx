import type { ArticleCard, ArticleKind } from '@pentad/shared/schemas';
import { ukWhen } from '@pentad/core/format';
import { Link } from '../router.tsx';
import { Cover } from './cover.tsx';

const KINDS: Record<ArticleKind, string> = { economy: 'Economy', ahead: 'Coming up', briefing: 'Morning briefing', week: 'The week', notice: 'Official notice', press: 'News reports' };
/** What sort of article it is, and when it came out. */
export const kindAndTime = ({ kind, published_at }: Pick<ArticleCard, 'kind' | 'published_at'>, asOf: string): string => `${KINDS[kind]} · ${ukWhen(published_at, asOf)}`;
/** Articles of Pentad's own, one below the other: each with its drawn cover, and each opens inside the app. */
export const ArticleRows = ({ articles, asOf }: { articles: readonly ArticleCard[]; asOf: string }) => (
  <ul className="artmore">{articles.map(a => <li key={a.id}><Link className="artrow" to={a.path}><span className="artrow-pic"><Cover cover={a.cover} /></span><span className="artrow-text"><span className="artmeta">{kindAndTime(a, asOf)}</span><b>{a.title}</b></span></Link></li>)}</ul>
);
