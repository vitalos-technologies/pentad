// What is kept off the page of the official records by rule (INT-085), and only counted there. A record stands on the page by its title alone, so it is the title that is looked at. In doubt it is left out. Pure.
import { FIRST_NAME } from '@pentad/core/intel/match';
import { speaksToAWriter } from '../../agents/clean.ts';
import { namesIn, wordsOf } from './words.ts';

/** `in`: those a title is about, with the office's own sentences under it. `firm`: whether these words are the name of a firm of the list, and not of a person. */
export interface Stocks { in: (title: string, lines: readonly string[]) => string[]; firm: (name: string) => boolean; /** Whether it names somebody who leads a firm of the list. */ person: (text: string) => boolean }
export const NO_STOCKS: Stocks = { in: () => [], firm: () => false, person: () => false };

/** An accusation or a case is only ever what an office says. */
export const CASE = /\b(?:charg(?:ed|es|ing)|accus\w*|alleg\w*|fraud\w*|defraud\w*|misconduct|misle(?:d|ading)|brib\w*|corrupt\w*|launder\w*|conspir\w*|indict\w*|convict\w*|guilty|plead\w*|sentenc\w*|sue[sd]?|suing|lawsuits?|courts?|litigation|violat\w*|unlawful\w*|illegal\w*|crim(?:e|es|inal\w*)|settle[sd]?|settlement with|enforcement|offen[cs]es?|insider trading|manipulat\w*|spoofing|penalt\w*|judgments?|prohibition|arrest\w*|embezzl\w*|steal\w*|stole|stolen|thefts?|extradit\w*|ponzi|pyramid schemes?|scam\w*|disqualif\w*|orders? against|seiz\w*|forfeit\w*)\b/i;
/** What is done to a product, a market or a country as well as to somebody. */
const DOUBT = /\b(?:warn(?:s|ed|ing)?|halt(?:s|ed|ing)?|revok\w*|sanction\w*|ban(?:s|ned|ning)?|scheme run)\b/i;
export const PERSON = /\b(?:man|men|woman|women|he|she|his|her|him|former|ceo|cfo|chief|executives?|officers?|directors?|(?:co-)?founders?|owners?|presidents?|traders?|brokers?(?!-dealers?)|advis[eo]rs?|employees?|accountants?|attorneys?|lawyers?|doctors?|physicians?|pharmacists?|residents?|nationals?|citizens?|individuals?|defendants?|persons?|couples?|brothers?|sisters?|husband|wife|sons?|nurses?|pastors?|influencers?|promoters?|ringleaders?|members?|operators?|head|engineers?|managers?|scientists?|professors?|officials?|business(?:man|men|woman|women)|landlords?)\b/i;
/** "Dr. Example". */
const TITLED = /\b(?:Dr|Mr|Mrs|Ms|Sir|Prof|Professor|Judge|Senator|Governor)\.?\s+\p{Lu}/u;
/** "Kevin Example", "Kevin Q. Example". */
const BY_NAME = new RegExp(`${FIRST_NAME.source.replace(/\$$/, '')}\\p{Lu}`, 'u');
/** Who or what is known to be nobody: the public, a country, a firm or a body. */
const NOBODY = /^(?:(?:the|of|that|about|against|all|some|certain|its|more|new)\b|consumers?|patients?|investors?|parents?|travell?ers?|health|people|companies|firms|banks|businesses|trading|imports?|exports?|sales?|use|authori[sz]ations?|approvals?|clearances?|rules?|guidance|Russia\w*|Belarus\w*|Iran\w*|China|Chinese|North Korea\w*|Venezuela\w*|Cuban?|Syrian?|Myanmar|Burma|Ukrain\w*|Israeli?|Turk\w*|India\w*|European|American)/i;
export const ORGANISATION = /\b(?:Inc|Corp|Corporation|LLC|Ltd|Limited|LP|LLP|PLC|plc|AG|SA|NV|Co|Company|Companies|Bank|Bancorp|Group|Holdings?|Capital|Partners|Funds?|Trust|Technolog(?:y|ies)|Systems|Services?|Industries|International|Global|Energy|Pharma\w*|Therapeutics|Labs?|Laboratories|Health\w*|Hospital|Medical|Insurance|Grid|Foods|Motors|Airlines|Airways|Stores|Software|Semiconductors?|Media|Entertainment|Electric|Brands|Products|Networks|Investments|Ventures|Logistics|Chemicals|Materials|Solutions|Devices|Platforms|Financial|Securities|Exchange|Commission|Commodity|Department|Division|Office|Bureau|Agency|Authority|Administration|Board|Courts?|Circuit|District|Act|Code|Regulations?|Rules?|Section|Union|States?|Kingdom|Governments?|Treasury|Markets?|University|Program(?:me)?|Directive|Parliament|Council|Ministry|America|Europe|New York|New Jersey|California|Texas|Florida|San Francisco|Los Angeles|Hong Kong|Puerto Rico|South Korea|North Carolina|South Carolina|Washington|White House)\b/;
/** A title about rules for everybody, such as one on manipulation, accuses nobody, unless it says so besides. */
const RULES = /\b(?:rules?|rulemaking|guidance|guidelines?|consult\w*|propos\w*|standards?|priorities|framework|strategy|conference|roundtable|reports?|statistics|results)\b/i;
const AGAINST = /\b(?:charg(?:es|ed|ing)|sue[sd]?|suing|indict\w*|convict\w*|sentenc\w*|plead\w*|guilty|settle[sd]?|settlement with|judgments?|orders|ordered|bars|barred|fined|penalt\w*)\b/i;
const FIRM = /\b(?:Inc|Corp|Corporation|LLC|Ltd|Limited|LP|LLP|PLC|plc|AG|SA|NV|Co|Company|Companies|Bank|Bancorp|Group|Holdings?|Capital|Partners|Funds?|Trust|Technolog(?:y|ies)|Systems|Services?|Industries|International|Global|Energy|Pharma\w*|Therapeutics|Labs?|Laboratories|Health\w*|Hospital|Medical|Insurance|Foods|Motors|Airlines|Airways|Stores|Software|Semiconductors?|Media|Entertainment|Electric|Brands|Products|Networks|Investments|Ventures|Logistics|Chemicals|Materials|Solutions|Devices|Platforms|Financial|Securities)\b/;
const has = (title: string, word: string): boolean => word.length > 2 && wordsOf(title).includes(word.toLowerCase());
/** "Example Sleep LLC (Example Dreams)": what stands in brackets behind a firm's ending is the firm's own short name. */
const SHORT_FOR = /\b(?:Inc|Corp|Corporation|LLC|Ltd|Limited|LP|LLP|PLC|plc|AG|SA|NV|Co)\b\.?,? \(([^()]{2,60})\)/g;
/** What was done to somebody, and whoever comes right behind it. */
const DONE_TO = '\\b(?:charges|sues|fines|finds|sanctions|orders|against|with)\\s+';
/** "13 businesses", "Eight Foreign Banks": many firms, and nobody. */
const MANY = new RegExp(`(?:${DONE_TO}|^(?:\\p{Lu}+: )?)(?:\\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|multiple)\\s+(?:\\p{L}[\\p{L}.-]*\\s+){0,3}(?:businesses|companies|firms|banks|entities|exchanges|manufacturers|suppliers|retailers|airlines|broker-dealers|lenders|insurers|funds)\\b`, 'iu');
/** "Charges Kite for": a name of one word, which the office's sentences never give as a part of somebody's. */
const alone = (title: string, name: string): boolean => new RegExp(`${DONE_TO}${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+(?:for|with|over|to|in|on|after)\\b|[,:]|$)`, 'iu').test(title);
/** "Sanctions on Viktor Example": whoever comes right behind it, unless that is known to be nobody. */
const doneTo = (title: string): boolean => [...title.matchAll(/\b(?:warn(?:s|ed|ing)?|halt(?:s|ed|ing)?|revok\w*|ban(?:s|ned|ning)?|sanctions?(?: on| against)?|run by)\s+(?=(.+)$)/gi)].some(m => !NOBODY.test(m[1]!) && !ORGANISATION.test(m[1]!.split(/\s+/).slice(0, 4).join(' ')));
/**
 * A person never stands on the page as accused, whoever accuses. An accusation is shown where its title names a firm, or only says that there were many, and gives nobody's name. In a title every word can have a capital,
 * so the office's own sentences (`lines`) say which of them is a name; where there are none, only a stock of Pentad's list is known for sure. `stocks`: those of the list. `always`: every notice of this feed is a case.
 */
export function mayNameAPerson(title: string, lines: readonly string[], stocks: Stocks, always = false): boolean {
  const bare = lines.length === 0, accuses = always || CASE.test([title, ...lines].join(' ')) || (bare && AGAINST.test(title));
  const names = lines.flatMap(namesIn).map(n => n.name.replace(/^The\s+/, '')), parts = (join: RegExp): string[][] => names.flatMap(n => n.split(join)).map(n => n.split(/\s+/)).filter(n => n.length > 1);
  const short = new Set(lines.flatMap(l => [...l.matchAll(SHORT_FOR)].map(m => m[1]!)));
  const people = parts(/\s+(?:and|of|for|the)\s+/).filter(n => !ORGANISATION.test(n.join(' ')) && !stocks.firm(n.join(' ')) && !short.has(n.join(' ')));
  // Somebody whom the office's own sentences name is not in a title that accuses, and where his first name shows that he is a person, in no title.
  if (people.some(n => has(title, n.at(-1)!) && (accuses || BY_NAME.test(n.join(' '))))) return true;
  if (!accuses && !DOUBT.test(title)) return false;
  if (stocks.person(title) || TITLED.test(title) || (BY_NAME.test(title) && (bare || stocks.in(title, lines).length === 0))) return true;
  if (!accuses) return PERSON.test(title) || doneTo(title);
  if (!always && !((CASE.test(title) || bare) && (!RULES.test(title) || AGAINST.test(title)))) return false;
  // With a title alone nobody says who it is that stands beside the stock.
  if (stocks.in(title, lines).length > 0) return bare && (PERSON.test(title) || /\s(?:and|&)\s|[,;]/i.test(title));
  if (PERSON.test(title)) return true;
  if (MANY.test(title) && (lines.length > 0 || !/\band\b|[,;&]/i.test(title))) return false;
  return !parts(/\s+and\s+/).some(n => FIRM.test(n.join(' ')) && has(title, n[0]!)) && !names.some(n => !/\s/.test(n) && alone(title, n));
}

export const KEPT_OUT = ['it speaks to a writer', 'it may accuse a person'] as const;
export type KeptOut = (typeof KEPT_OUT)[number];
export const keptOut = (title: string, lines: readonly string[], stocks: Stocks, always = false): KeptOut | null => (speaksToAWriter(title) ? KEPT_OUT[0] : mayNameAPerson(title, lines, stocks, always) ? KEPT_OUT[1] : null);
