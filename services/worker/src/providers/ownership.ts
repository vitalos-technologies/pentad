// A Form 4 as SEC sends it: XML after its "EDGAR Ownership XML Technical Specification". What an insider bought, sold, was given or gave away.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { BadRow, clip, date, decimal, orNull, plain, rowsOf } from './check.ts';

export type InsiderKind = 'buy' | 'sale' | 'award' | 'option' | 'tax' | 'gift' | 'private' | 'other';
export type InsiderRole = 'ceo' | 'cfo' | 'officer' | 'director' | 'owner' | 'other';
export interface InsiderLine {
  /** Its place in the form. */
  line: number; personKey: string; person: string; role: InsiderRole; title: string | null; kind: InsiderKind; code: string; /** Null when the form doesn't say. */ planned: 0 | 1 | null;
  qty: string; price: string | null; valueCents: number | null; heldAfter: string | null; tradedOn: string;
}
export interface Ownership { issuer: string; amended: boolean; lines: InsiderLine[]; bad: number }

/** SEC's transaction codes (its page "Forms 3, 4, 5: codes"). A code that is not here is 'other'. */
const KINDS: Record<string, InsiderKind> = { P: 'buy', S: 'sale', A: 'award', M: 'option', C: 'option', X: 'option', O: 'option', E: 'option', H: 'option', F: 'tax', G: 'gift' };
/** A trade that was not made on the open market, though its code is the same. */
const PRIVATE = /privately|private (?:placement|transaction|sale|purchase)|underwrit|(?:public|registered|secondary) offering/i;

const inner = (xml: string, tag: string): string[] => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => m[1]!);
/** The form puts most of its fields in a <value> of their own. */
const field = (xml: string, tag: string): string | null => { const all = inner(xml, tag)[0]; return all === undefined ? null : plain(inner(all, 'value')[0] ?? all) || null; };
const yes = (v: string | null): boolean => v === '1' || v?.toLowerCase() === 'true';

function roleOf(relation: string, title: string | null): InsiderRole {
  if (yes(field(relation, 'isOfficer'))) return /chief executive|\bceo\b|principal executive/i.test(title ?? '') ? 'ceo' : /chief financial|\bcfo\b|principal financial/i.test(title ?? '') ? 'cfo' : 'officer';
  return yes(field(relation, 'isDirector')) ? 'director' : yes(field(relation, 'isTenPercentOwner')) ? 'owner' : 'other';
}

export function readOwnership(xml: string): Ownership {
  const form = field(xml, 'documentType'), issuer = field(inner(xml, 'issuer')[0] ?? '', 'issuerCik') ?? '';
  if (!/^4(\/A)?$/.test(form ?? '') || !/^\d{1,10}$/.test(issuer)) throw new BadRow('not a Form 4');
  // A form of several people is about the same shares: the first one stands for them.
  const owner = inner(xml, 'reportingOwner')[0] ?? '', relation = inner(owner, 'reportingOwnerRelationship')[0] ?? '', personKey = field(owner, 'rptOwnerCik') ?? '', person = field(owner, 'rptOwnerName');
  if (!/^\d{1,10}$/.test(personKey) || !person) throw new BadRow('nobody is named');
  const words = field(relation, 'officerTitle') ?? field(relation, 'otherText'), title = words && clip(words, 100), role = roleOf(relation, title);
  const box = field(xml, 'aff10b5One'), notes = new Map([...xml.matchAll(/<footnote\s+id="([^"]+)"\s*>([\s\S]*?)<\/footnote>/g)].map(m => [m[1]!, plain(m[2]!)]));
  const all = [...xml.matchAll(/<(nonDerivative|derivative)Transaction>([\s\S]*?)<\/\1Transaction>/g)].map((m, line) => ({ derivative: m[1] === 'derivative', body: m[2]!, line }));
  const { rows: lines, bad } = rowsOf(all, (item): InsiderLine => {
    const { derivative, body, line } = item as (typeof all)[number], code = field(body, 'transactionCode') ?? '';
    if (!/^[A-Z]$/.test(code)) throw new BadRow('no code');
    const said = [...body.matchAll(/<footnoteId\s+id="([^"]+)"/g)].map(m => notes.get(m[1]!) ?? '').join(' ');
    const qty = decimal(field(body, 'transactionShares'), 'zero or more'), paid = field(body, 'transactionPricePerShare'), price = paid === null ? null : orNull(() => decimal(paid, 'above zero'));
    const kind = KINDS[code] ?? 'other', after = field(body, 'sharesOwnedFollowingTransaction');
    return {
      line, personKey: personKey.padStart(10, '0'), person: clip(person, 100), role, title, code,
      // Buying an option is not buying the share.
      kind: kind === 'buy' || kind === 'sale' ? (derivative ? 'option' : PRIVATE.test(said) ? 'private' : kind) : kind,
      planned: box === null ? (/10b5-1/i.test(said) ? 1 : null) : yes(box) ? 1 : 0,
      qty, price, valueCents: price === null ? null : cents(qty, price), heldAfter: after === null ? null : orNull(() => decimal(after, 'zero or more')), tradedOn: date(field(body, 'transactionDate')?.slice(0, 10)),
    };
  });
  return { issuer: issuer.padStart(10, '0'), amended: form !== '4', lines, bad };
}

function cents(qty: string, price: string): number {
  const units = parseDecimal(qty) * parseDecimal(price), one = 10n ** 16n, whole = Number((units + one / 2n) / one);
  if (!Number.isSafeInteger(whole)) throw new BadRow(`a value of ${formatDecimal(units / 10n ** 9n)}`);
  return whole;
}
