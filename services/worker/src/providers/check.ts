// Checks on what a provider sent, before anything is stored (DAT-007). Each returns the clean value or throws; `rowsOf`
// counts the rows that threw and keeps the rest.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';

export class BadRow extends Error {}
const bad = (what: string): never => { throw new BadRow(what); };

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const object = (v: unknown): Json => (isObject(v) ? v : bad('not an object'));
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : bad('not a list'));

/** Decimal text, rounded to the nine places the rules use. A number arrives as JavaScript read it: never recalculated. */
export function decimal(v: unknown, min: 'above zero' | 'zero or more' | 'any' = 'any'): string {
  if (typeof v !== 'number' && typeof v !== 'string') return bad('not a number');
  let units: bigint;
  try { units = parseDecimal(String(v), 'round'); } catch { return bad('not a number'); }
  if ((min === 'above zero' && units <= 0n) || (min === 'zero or more' && units < 0n)) return bad('out of range');
  return formatDecimal(units);
}

export const text = (v: unknown, max: number): string => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : bad('not text'));

export function date(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return bad('not a date');
  const ms = Date.parse(v);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v ? v : bad('not a date');
}

/** A time with its offset, as UTC. Text without one is refused: it would be read in this machine's own zone. */
export function time(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v)) return bad('not a time');
  date(v.slice(0, 10));
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? bad('not a time') : new Date(ms).toISOString();
}

export function link(v: unknown): string {
  if (typeof v !== 'string' || v.length > 2000 || !URL.canParse(v)) return bad('not a link');
  const url = new URL(v);
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : bad('not a link');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Longer text is cut before it is cleaned, so that no story can use up the run's time. */
const MAX_RAW = 5000;
/** Characters that are not seen but can hide or turn round what is: formatting, direction and variation marks. */
const UNSEEN = /\p{Cf}|[\u{FE00}-\u{FE0F}]|[\u{E0100}-\u{E01EF}]/gu;
/** Half of a character, left by a cut. */
const HALF = /[\uD800-\uDBFF]$/;

/** Entities read once, and characters that are not seen taken out. */
export const entities = (v: string): string =>
  v.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (all, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : parseInt(hex ?? '', 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
  }).replace(UNSEEN, '');

/** Plain text from text that may hold markup: tags out, entities read once, unseen characters out, spaces squeezed. */
export const plain = (v: string): string =>
  entities(v.slice(0, MAX_RAW).replace(HALF, '').replace(/<[^>]*>/g, ' ')).replace(/[\s\p{Cc}]+/gu, ' ').trim();

/** Cut at a word, with an ellipsis, so that the whole is at most `max` characters. */
export function clip(v: string, max: number): string {
  if (v.length <= max) return v;
  const cut = v.slice(0, max - 1).replace(HALF, '');
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** For a part an item can do without: a bad one is left out, and the item stays. */
export function orNull<T>(read: () => T): T | null {
  try { return read(); } catch (error) { if (error instanceof BadRow) return null; throw error; }
}

/** Real names with a dot or a slash inside a word. Anything else like that could be a link. */
const REAL = /(?<![\p{L}\p{N}])(?:Amazon\.com|JD\.com|Trip\.com|S\.p\.A\.|SA\/NV|A\/S)(?![\p{L}\p{N}./-])/giu;
/** "U.S.", "J.B." and "N.V.": single capitals with dots. */
const INITIALS = /(?<![\p{L}\p{N}.])(?:[A-Z]\.)+(?![\p{L}\p{N}])/gu;

/**
 * A company's, coin's or sector's name: shown on almost every screen, so it is held to more than other text. Null when it is
 * not plainly a name: a letter from another alphabet that looks like ours, a link, or an odd sign.
 */
export function properName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = clip(plain(v).normalize('NFKC'), 80);
  const rest = name.replace(REAL, ' ').replace(INITIALS, ' ');
  if (!/[\p{L}\p{N}]/u.test(name) || !/^[\p{Script=Latin}\p{M}\p{N} &.,'’()!+…-]*$/u.test(rest)) return null;
  return /[\p{L}\p{N}_-]\.[\p{L}\p{N}]|www|https?/iu.test(rest) ? null : name;
}

export function rowsOf<T>(items: readonly unknown[], read: (item: unknown) => T): { rows: T[]; bad: number } {
  const rows: T[] = [];
  let count = 0;
  for (const item of items) {
    try { rows.push(read(item)); } catch (error) { if (!(error instanceof BadRow)) throw error; count++; }
  }
  return { rows, bad: count };
}
