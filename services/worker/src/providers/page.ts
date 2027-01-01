// The plain text of a filing's page: what a reader would see, line by line. Whoever files writes the page, so every rule here goes through it once: a pattern
// that began again at each sign that is never closed would use up the step's time.
import { entities } from './check.ts';

const BREAKS = /<\/?(?:p|div|tr|br|h[1-6]|li|table|ul|ol|hr|title|center|page)\b[^<>]*>/gi;
/** Where something may begin that a page holds but does not show: a note, its style, and the figures for machines that a filing carries in front. */
const HIDING = /<!--|<(script|style|head|ix:header|div|span|p)\b([^<>]*)>/gi;

/** Signs a filing writes by name, beside the ones every reader here knows. */
const SIGNS: Record<string, string> = { rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: ' - ', ndash: '-', hellip: '…', bull: '•', reg: '®', trade: '™', copy: '©', cent: '¢', pound: '£', euro: '€', yen: '¥', times: '×', ensp: ' ', emsp: ' ', thinsp: ' ' };

/** Without what is hidden, each part up to the first tag that closes it. One that is never closed hides nothing, and its end is looked for only once. */
function shown(html: string): string {
  const open = new RegExp(HIDING), unclosed = new Set<string>();
  let all = '', from = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const name = m[1]?.toLowerCase() ?? '--';
    if (unclosed.has(name) || (/^(?:div|span|p)$/.test(name) && !/display:\s*none/i.test(m[2]!))) continue;
    const close = name === '--' ? /-->/g : new RegExp(`</${name}\\s*>`, 'gi');
    close.lastIndex = open.lastIndex;
    if (!close.exec(html)) { unclosed.add(name); continue; }
    all += `${html.slice(from, m.index)} `;
    from = open.lastIndex = close.lastIndex;
  }
  return all + html.slice(from);
}

export const pageText = (html: string): string =>
  entities(shown(html).replace(/&([a-z]+);/gi, (all, name: string) => SIGNS[name.toLowerCase()] ?? all).replace(BREAKS, '\n').replace(/<\/t[dh]\s*>/gi, ' ').replace(/<[^<>]*>/g, ''))
    .split('\n').map(line => line.replace(/[\s\p{Cc}]+/gu, ' ').trim()).filter(Boolean).join('\n');
