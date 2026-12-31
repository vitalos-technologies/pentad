// The plain text of a filing's page: what a reader would see, line by line.
import { entities } from './check.ts';

const BREAKS = /<\/?(?:p|div|tr|br|h[1-6]|li|table|ul|ol|hr|title|center|page)\b[^>]*>/gi;
/** What a page holds but does not show: its style, and the figures for machines that a filing carries in front. */
const HIDDEN = /<!--[\s\S]*?-->|<(script|style|head|ix:header)\b[\s\S]*?<\/\1\s*>|<(div|span|p)\b[^>]*display:\s*none[^>]*>[\s\S]*?<\/\2\s*>/gi;

/** Signs a filing writes by name, beside the ones every reader here knows. */
const SIGNS: Record<string, string> = { rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: ' - ', ndash: '-', hellip: '…', bull: '•', reg: '®', trade: '™', copy: '©', cent: '¢', pound: '£', euro: '€', yen: '¥', times: '×', ensp: ' ', emsp: ' ', thinsp: ' ' };

export const pageText = (html: string): string =>
  entities(html.replace(HIDDEN, ' ').replace(/&([a-z]+);/gi, (all, name: string) => SIGNS[name.toLowerCase()] ?? all).replace(BREAKS, '\n').replace(/<\/t[dh]\s*>/gi, ' ').replace(/<[^>]*>/g, ''))
    .split('\n').map(line => line.replace(/[\s\p{Cc}]+/gu, ' ').trim()).filter(Boolean).join('\n');
