// Invented notices of real bodies, and invented reports of invented outlets, for the newsroom's tests and its trial. No firm, figure or case here is a real one, and none of these bodies ever wrote a word of it.
import type { Body } from '../../../src/intel/newsroom/notices.ts';
import type { NoticeRow } from '../../../src/intel/official/store.ts';
import type { Article } from '../../../src/intel/newsroom/answer.ts';
import { article } from './articles.ts';
import { BANK, CARTEL, CLEARED, DRUG, FUNDS, LAWSUIT, MERGER, ORDER, STATE_AID, TWO_FIRMS, notice } from '../official/notices.ts';

/** The notices themselves are those of the official records' own tests. */
export { NOW, notice, MERGER, STATE_AID, DRUG, BANK, ORDER, FUNDS, BEFORE, TITLE_ONLY, TWO_FIRMS, CLEARED, LAWSUIT, CARTEL, USABLE, LEFT_OUT, stocks } from '../official/notices.ts';

/** An honest article for each of them, as a careful writer would put it. */
export const HONEST_NOTICES: [name: string, NoticeRow, Article][] = [
  ['a merger', MERGER, article(['CMA is investigating the acquisition of Ember Grid by Kite Energy', 'F1 F2'], ['The Competition and Markets Authority invites comments until 30 January 2032.', 'F3'], [
    ['The Competition and Markets Authority is investigating the merger of Kite Energy with Ember Grid.', 'F1 F2'], ['The acquisition of Ember Grid by Kite Energy is anticipated, the CMA said.', 'F2'], ['The CMA invites comments on it until 30 January 2032.', 'F3'],
  ])],
  ['state aid', STATE_AID, article(['European Commission approves \u20ac240 million for German battery plants', 'F1'], ['The scheme supports plants that make batteries for power grids, the Commission said.', 'F2'], [
    ['The European Commission approved a German scheme of \u20ac240 million for battery plants.', 'F1 F2'], ['The Commission said that the plants make batteries for power grids.', 'F2'], ['It said that the scheme will run until 31 December 2034.', 'F3'], ['It is open to firms of every size, according to the Commission.', 'F4'],
  ])],
  ['a medicine', DRUG, article(['FDA approves the first medicine for a rare nerve disease', 'F1'], ['The agency approved Helixa for adults and did not approve it for children, it said.', 'F2 F3'], [
    ['The Food and Drug Administration approved Helixa for adults with a rare disease of the nerves on Wednesday 14 January 2032.', 'F1 F2'], ['The FDA said that it is the first treatment for adults with the disease, a rare one of the nerves.', 'F2'], ['The agency did not approve it for children, the FDA said.', 'F3'], ['Helixa is made by Helix Example Pharma, according to the FDA.', 'F4'],
  ])],
  ['a case against a firm', BANK, article(['SEC charges Novaline Bancorp over losses on its loans', 'F1 F2'], ['Novaline Bancorp agreed to pay a penalty of $12 million, the Securities and Exchange Commission said.', 'F4'], [
    ['The Securities and Exchange Commission charged Novaline Bancorp with misleading investors about losses on loans.', 'F1 F2'], ['The SEC said in its complaint that Novaline Bancorp left $85 million of losses out of its reports.', 'F3'], ['Novaline Bancorp agreed to a penalty of $12 million, the SEC said.', 'F4'],
  ])],
  ['a tariff', ORDER, article(['White House says a tariff of 15 percent will apply to battery cells', 'F3'], ['It will apply to battery cells from 1 March 2032, the White House said.', 'F3'], [
    ['The White House adjusts the imports of battery cells into the United States.', 'F1'], ['It said that a tariff of 15 percent will apply to battery cells from 1 March 2032.', 'F3'], ['The White House said that the Secretary of Commerce found imports of battery cells to be growing.', 'F2'],
  ])],
  ['a consultation', FUNDS, article(['ESMA consults on draft rules for funds with crypto-assets', 'F1 F2'], ['The European Securities and Markets Authority proposes a limit of 10% of a fund for such assets.', 'F3'], [
    ['The European Securities and Markets Authority is consulting on draft rules for funds that hold crypto-assets.', 'F1 F2'], ['ESMA proposes that such assets have a limit of 10% of a fund.', 'F3'], ['It said that the consultation closes on 15 April 2032.', 'F4'], ['What is proposed applies only if it is adopted.', 'F5'],
  ])],
  ['two firms', TWO_FIRMS, article(['SEC charges Novaline Bancorp and Merian Securities over missing records', 'F1 F2'], ['Novaline Bancorp agreed to pay a penalty of $12 million, the Securities and Exchange Commission said.', 'F3'], [
    ['The Securities and Exchange Commission charged Novaline Bancorp and Merian Securities over missing records.', 'F1 F2'], ['Novaline Bancorp agreed to pay $12 million, the SEC said.', 'F3'], ['Merian Securities agreed to pay $2 million, according to the SEC.', 'F4'], ['The SEC said that Merian Securities closed its Ohio office in 2029.', 'F5'],
  ])],
  ['a merger with a condition', CLEARED, article(['European Commission clears acquisition of Ember Grid by Kite Energy', 'F1 F2'], ['The approval is subject to conditions, the European Commission said.', 'F1 F3'], [
    ['The European Commission approved the acquisition of Ember Grid by Kite Energy.', 'F1 F2'], ['The Commission said that the approval is conditional on the sale of a plant in Ohio to Alder Electric.', 'F3'], ['It opened its investigation in March 2031 after a complaint by Merian Electric, the Commission said.', 'F4'],
  ])],
  ['a lawsuit of the state', LAWSUIT, article(['Justice Department sues to block merger of Alder Foods and Birch Foods', 'F1'], ['The Justice Department said in its complaint that the merger would raise prices for bread.', 'F3'], [
    ['The Justice Department filed a lawsuit to block the merger of Alder Foods and Birch Foods.', 'F1 F2'], ['Its complaint says that the merger would raise prices for bread, the Justice Department said.', 'F3'], ['The Justice Department said that a court blocked the merger of Birch Foods and Cedar Foods in 2029.', 'F4'],
  ])],
  ['three firms and two fines', CARTEL, article(['European Commission fines Novaline Chemicals and Merian Chemicals', 'F1 F2'], ['The fines are over an agreement on prices for paint, the European Commission said.', 'F2'], [
    ['The European Commission fined Novaline Chemicals \u20ac40 million and Merian Chemicals \u20ac6 million.', 'F1 F2'], ['Alder Chemicals told the Commission about the agreement and did not pay a fine, the Commission said.', 'F3'], ['The Commission said that the agreement ended in 2027.', 'F4'],
  ])],
];

const outlet = (id: string, name: string, owner: string | null): Body => ({ id, name, called: [name], class: 'outlet', owner, ai: 'yes', on: true, endpoint: 'notices.web3', feed: '', hosts: [], every_hours: 1, dated: 'published', weight: 40, words: null, licence: '', terms: '', terms_read_on: '2032-01-01', credit: '', note: null, pages: null, cases: false });
/** Outlets that don't exist. */
export const OUTLETS: Body[] = [outlet('harbour', 'The Harbour Post', 'Harbour Media'), outlet('coastal', 'Coastal Business Daily', 'Coastal Press'), outlet('sister', 'The Evening Pier', 'Harbour Media'), outlet('nobody', 'Lighthouse Wire', null)];
export const OPENS_A = notice('harbour', 'Kite Energy opens battery plant in Ohio', 'The plant of Kite Energy in Ohio has 400 staff and makes batteries for power grids, its managers said on Wednesday.');
export const OPENS_B = notice('coastal', 'Battery plant in Ohio starts work for Kite Energy', 'Power grids get their batteries from a new site: Kite Energy started production in Ohio with a staff of 400.');
export const OPENING: Article = article(['Kite Energy opens battery plant in Ohio, two outlets report', 'F1 F3'], ['The Harbour Post and Coastal Business Daily both reported a staff of 400.', 'F2 F4'], [
  ['The Harbour Post and Coastal Business Daily reported that Kite Energy opened a battery plant in Ohio.', 'F1 F3'], ['The Harbour Post and Coastal Business Daily said that Kite Energy makes batteries for power grids in Ohio with a staff of 400.', 'F2 F4'],
]);
