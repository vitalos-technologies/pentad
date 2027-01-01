// The news brake (ADR-023). The list was tried on three days of public headlines; the ones here are in their shape, about companies that don't exist.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEWS_NOT_READ, OLDER_NEWS_NOT_READ, isEventReason } from '../src/events.ts';
import { NEWS_TOPICS, newsStop, topicOf, type NewsStopRules, type NewsTopic } from '../src/newsstop.ts';

const SAYS: Record<NewsTopic, string[]> = {
  bankruptcy: ['Nasdaq lifts trading halt in Novaline after Chapter 11 filing', 'Novaline defeats patent case, files for bankruptcy', 'Novaline exits bankruptcy court with Chapter 7 liquidation', 'Novaline is going bust', 'Novaline collapses into administration', 'Novaline enters administration', 'Novaline to be wound up', 'Novaline defaults on its debt', 'Novaline defaults on bonds', 'Novaline Files For Bankruptcy. What Should Investors Do?', 'Novaline Plunges After Chapter 11 Filing. Time To Buy?', 'Novaline files for Chapter 11 - is it over?', 'Novaline shares resume trading, fall 60% after Chapter 11 filing', 'Novaline seeks creditor protection', 'Novaline wins protection from creditors', 'Novaline files for Chapter 11', 'Novaline warns of bankruptcy as cash runs out', 'Court declares Novaline insolvent', 'Novaline Holdings LLC Files For Chapter 11 Bankruptcy Protection', 'Novaline Files For Chapter 11; Shareholders Face Losses', 'Why Is Novaline Stock Falling After Its Chapter 11 Filing?'],
  accounts: ['Judge dismisses lawsuit against Novaline; auditor resigns', 'Novaline warns of going concern doubt', 'Novaline: substantial doubt about its ability to continue', 'Novaline delays annual report after audit', 'Novaline overstated revenue for two years', 'Novaline admits misstatement of its earnings', 'Novaline files Form 8-K on non-reliance', 'Novaline gives notice of nonreliance', 'Short seller says Novaline cooked its books', 'Novaline to restate two years of earnings', 'Novaline shares slide on accounting irregularities', "Novaline's auditor resigns", 'Novaline says 2025 accounts should no longer be relied upon', 'Novaline CFO Exits Amid Accounting Probe', 'Novaline’s Auditor Example & Young Resigns', 'Novaline: Accounts Should Not Be Relied Upon', 'Novaline Finds Material Weaknesses'],
  fraud: ['Novaline emerges from Chapter 11, faces new SEC fraud charges', 'SEC ends investigation into Novaline as DOJ charges CEO with fraud', 'Court overturns ruling that closed the fraud case against Novaline', 'Novaline loses bid to have fraud charges dropped', 'Novaline fails to get fraud lawsuit dismissed', 'Novaline sued for securities fraud by SEC', 'Investor alert: SEC charges Novaline with fraud', 'Novaline (NYSE:NOVA) hit by "fraud" claim', 'Novaline CEO charged with fraud', 'Short seller accuses Novaline of fraud', 'Novaline faces fraud lawsuit in Delaware', 'Novaline CEO Dismissed After Fraud Investigation', 'Novaline Shares Are Tumbling After SEC Fraud Charges: What’s Going On?'],
  delisting: ['Novaline gets Nasdaq noncompliance notice', 'Nasdaq to remove Novaline shares from listing', 'Novaline gets delisting notice from Nasdaq', 'Exchange to delist Novaline'],
  halt: ['Trading in Novaline shares halted', 'Trading of Novaline Inc. stock is suspended', 'Novaline trading halted, news pending', 'Nasdaq halts trading in Novaline', 'Novaline shares suspended in New York', 'Novaline Shares Halted On Circuit Breaker To The Downside', 'Nasdaq suspends Novaline share trading'],
  recall: ['Novaline avoids delisting, recalls 2 million cars', 'Recall lifted in Canada as Novaline widens recall in US', 'Novaline recalls a popular heater after fires', 'Novaline recalls an infant seat', "Novaline recalls workers' helmets", 'Novaline recalls 55,000 vehicles over engine fires', 'Carbon monoxide recall widens at Novaline', 'Novaline Stock Ends Lower After Recall Of 2 Million Vehicles', 'Novaline Recalls FDA-Cleared Pump'],
  probe: ['Novaline cleared of fraud but faces bribery probe', 'Novaline drops lawsuit against rival, SEC opens probe into accounts', 'Charges dropped against ex-CFO; Novaline CEO indicted', 'Novaline avoids trial, pleads guilty to criminal charges', 'Novaline CEO arrested', 'Novaline offices searched by police', 'China investigates Novaline over chips', "Germany's cartel office investigates Novaline", 'Novaline CEO indicted', 'Novaline pleads guilty', 'Novaline accused of bribery abroad', 'Fraud prevention firm Novaline indicted', 'US regulator expands Novaline door handle probe to 3.7 million vehicles', 'Florida subpoenas Novaline over privacy claims', 'New York attorney general investigates Novaline’s board', 'SEC charges Novaline over disclosures', 'Novaline under federal investigation', 'Novaline Shares Drop After SEC Probe', 'Novaline Drops 5%, SEC Probe Cited', 'SEC Opens Inquiry Into Novaline', 'US Sues Novaline Over Pricing', 'DOJ Files Antitrust Lawsuit Against Novaline', 'Novaline Sued By California Attorney General', 'Federal charges for a former Novaline executive', 'EU Opens Antitrust Investigation Of Novaline'],
};
test('each grave thing is found by its words', () => {
  assert.deepEqual(Object.keys(SAYS).sort(), [...NEWS_TOPICS].sort());
  for (const [topic, headlines] of Object.entries(SAYS)) for (const h of headlines) assert.equal(topicOf(h), topic, h);
});

test('the same words in another sense, a question, a law firm looking for clients, or the end of a matter stop nothing', () => {
  for (const h of [
    'Novaline launches fraud detection for small banks', 'Novaline joins anti-fraud alliance', 'Online fraud hits Cyprus as Novaline grows',
    'Founder recalls how he left Novaline', 'Novaline emerges from bankruptcy', 'SEC drops Novaline probe', 'Judge dismisses fraud lawsuit against Novaline', 'Novaline cleared of fraud', 'Novaline cleared of fraud charges, shares rise', 'Fraud case against Novaline and Example dismissed', 'Novaline and Example cleared in fraud probe', 'SEC ends probe into Novaline after two years', 'Novaline recalls workers to the office', 'Founder recalls a time before Novaline', 'If Novaline files for bankruptcy, what happens next?', 'Is it fraud, or is Novaline misread?', 'Novaline shares resume trading', 'Novaline removed from Nasdaq 100', 'INVESTOR ALERT: Example LLP Announces SEC Charges Against Novaline, Deadline Near', 'Judge Tosses Novaline Fraud Lawsuit, Ending Case', 'Novaline CEO recalls early days', 'Novaline probe card orders rise', 'Novaline holds recall election talks', 'Novaline supercharges its notes app', 'Novaline halts production to manage inventory', 'Novaline halts shipments to China',
    'Novaline investigates outage that hit thousands of users', 'Novaline space probe reaches orbit', 'Is Novaline the next bankruptcy?', 'Novaline will voluntarily delist from London',
    'NOVA ALERT: Example & Example, P.C. is investigating Novaline on behalf of investors', 'Example Law Firm encourages Novaline investors to inquire about securities class action investigation', 'NOVA Investors Have Opportunity to Lead Novaline Securities Fraud Lawsuit', 'NOVA Stock News: Novaline Sued for Securities Fraud Over Alleged Misstatements',
    'Novaline emerges from Chapter 11', 'Novaline defeats $2 billion fraud case', 'SEC ends investigation into Novaline', 'Nasdaq lifts Novaline trading halt', 'Novaline quarterly profit beats estimates', '',
    'FDA Clears Novaline’s Investigational New Drug Application', 'Investigators Meet At Novaline Trial Site', 'Novaline Q3 Profit Falls On Restructuring Charges; US Sales Rise', 'US Restructuring Charges Weigh On Novaline', 'Novaline Sues US Government Over Tariff Refunds', 'Novaline Stock Falls As Dividend Suspended',
    'Novaline Exits Bankruptcy', 'SEC Ends 3-Year Probe Into Novaline', 'Fraud case against Novaline dismissed', 'Judge Tosses Novaline Fraud Lawsuit', 'Novaline Cleared In Fraud Probe', 'Novaline Walks From Medicare Fraud Charge Without Paying A Dime', 'Novaline Buys Stores Of Bankrupt Rival', 'Novaline Investors With Losses Encouraged To Contact Example & Example',
  ]) assert.equal(topicOf(h), null, h);
});

const rules: NewsStopRules = { days: { bankruptcy: 10, accounts: 10, fraud: 5, delisting: 5, halt: 3, recall: 3, probe: 3 } };
const NOW = '2027-01-06T21:20:00.000Z', one = (text: string, publishedAt: string) => ({ text, publishedAt });
test('a headline stands for the days of its topic, its own day in London being the first, and is not known before it is out', () => {
  const ask = (publishedAt: string, now = NOW, text = 'Novaline recalls 55,000 vehicles') => newsStop([one(text, publishedAt)], rules, now);
  assert.equal(ask('2027-01-06T09:00:00Z'), 'No buy before 9 Jan: a headline of 6 Jan speaks of a recall.');
  assert.equal(ask('2027-01-04T00:00:00Z'), 'No buy before 7 Jan: a headline of 4 Jan speaks of a recall.');
  assert.equal(ask('2027-01-03T23:59:59Z'), null);
  assert.equal(ask('2027-01-06T21:20:01Z'), null);
  assert.equal(ask('2026-12-29T09:00:00Z', NOW, 'Novaline files for Chapter 11'), 'No buy before 8 Jan: a headline of 29 Dec 2026 speaks of a bankruptcy.');
  // Half past eleven at night UTC in summer is the next day in London.
  assert.equal(ask('2027-07-01T23:30:00Z', '2027-07-04T20:00:00Z'), 'No buy before 5 Jul: a headline of 2 Jul speaks of a recall.');
});

test('the one that stands longest is named, no news is no reason to wait, and no model ever reads the reason', () => {
  const why = newsStop([one('Novaline recalls 55,000 vehicles', '2027-01-06T09:00:00Z'), one('Novaline CEO charged with fraud', '2027-01-05T09:00:00Z'), one('Novaline opens an office', '2027-01-06T10:00:00Z')], rules, NOW);
  assert.equal(why, 'No buy before 10 Jan: a headline of 5 Jan speaks of fraud.');
  assert.equal(isEventReason(why ?? ''), true);
  for (const reason of [NEWS_NOT_READ, OLDER_NEWS_NOT_READ]) assert.equal(isEventReason(reason), true);
  assert.equal(newsStop([], rules, NOW), null);
  // One story with a time nobody can read takes nothing else with it.
  assert.equal(newsStop([one('Novaline files for Chapter 11', '2027-01-06 at noon'), one('Novaline CEO charged with fraud', '2027-01-05T09:00:00Z')], rules, NOW), why);
});
