// Names that hang together (config/intel-links.json): written by hand, so what follows from them is always shown as inferred.
import file from '../../../../config/intel-links.json';
import type { Link } from '@pentad/core/intel/connections';

const written = file.links as { a: string; how: 'supplier' | 'competitor'; b: string }[];
/** What the others are to this name. */
export const linksOf = (symbol: string): Link[] => written.flatMap(({ a, how, b }): Link[] => (b === symbol ? [{ symbol: a, how }] : a === symbol ? [{ symbol: b, how: how === 'supplier' ? 'customer' : how }] : []));
