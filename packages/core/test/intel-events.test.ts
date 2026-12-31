// What kind of event a headline tells of and which way it points. Every headline here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventOf } from '../src/intel/events.ts';

for (const [title, type, direction] of [
  ['Example Corp beats estimates as quarterly profit jumps 12%', 'earnings', 1],
  ['Example Corp quarterly revenue falls 8%', 'earnings', -1],
  ["Example India's FY26 profit falls 14.7%", 'earnings', 0], ['Example Corp quarterly sales in China fall 9%', 'earnings', -1], ['Example Corp Quarterly Sales In China Fall 9%', 'earnings', -1], // a part in one country; the company in one country
  ['Example Corp shares fall despite record quarterly profit', 'earnings', 0], // both ways: open
  ['Example Corp raises full-year forecast', 'guidance_up', 1], ['Example Corp slashes its annual guidance', 'guidance_down', -1], ['Example plc issues profit warning', 'profit_warning', -1],
  ['Example Corp raises quarterly dividend to $1.10', 'dividend', 1], ['Example Corp suspends its dividend', 'dividend_cut', -1], ['Example Corp announces $5 billion share buyback', 'buyback', 1], ['Example Corp prices $300 million stock offering', 'share_issue', -1],
  ['Example Corp to acquire Sample Inc for $2 billion', 'deal', 0], ['Example Corp wins $400 million Navy contract', 'contract', 1], ['Example Corp unveils new tractor', 'launch', 0],
  ['Example Corp names Alex Sample chief executive', 'appointment', 0], ['Example Corp CEO to retire in June', 'departure', 0], ['Example Corp ousts CEO after inquiry into expenses', 'departure', -1],
  ['Regulators probe Example Corp over prices', 'investigation', -1], ['FTC sues Example Corp over subscriptions', 'lawsuit', -1],
  ['Example Corp sues Sample Inc over patents', 'lawsuit', 0], // who sues whom: open
  ['Judge throws out fraud lawsuit against Example Corp', 'lawsuit', 1], ['Judge refuses to dismiss lawsuit against Example Corp', 'lawsuit', 0],
  ['Example Corp files for Chapter 11', 'bankruptcy', -1], ['Example Corp emerges from bankruptcy', 'bankruptcy', 0], ['Example Corp to lay off 900 workers', 'layoffs', 0], ['Example Corp halts production at its Ohio plant', 'supply', -1],
  ['Example Corp says data breach exposed customer records', 'cyber', -1], ['Example Corp restates earnings after accounting errors', 'accounting', -1], ['Nasdaq to delist Example Corp', 'delisting', -1],
  ['FDA approves Example drug for asthma', 'approval', 1], ['FDA rejects Example drug for asthma', 'approval', -1], ['Example Corp recalls 40,000 heaters', 'recall', -1],
  ['Crypto exchange hacked, $40 million in tokens stolen', 'hack', -1], ['Example network hard fork goes live, token holders told', 'upgrade', 0],
] as const) test(`${type} ${direction}: ${title}`, () => assert.deepEqual(eventOf(title, []), { type, direction }));

for (const title of [
  'Is Example Corp a buy after its earnings beat?', 'Example Corp vs. Sample Inc: which stock is the better buy', 'Prediction: Example Corp will double its profit', // views
  'Example & Sample LLP reminds Example Corp investors of class action deadline', 'Example Corp securities fraud: investors with losses should contact the firm', // lawyers looking for clients
  'SHAREHOLDER NOTICE: Sample LLP Reminds Investors of the Class Action Lawsuit Against Example Corp', 'Sample Investigates Potential Example Corp Investor Claims After Report',
  'Example Corp says no cyber attack behind its slow website', 'Example Corp sends best wishes for the season',
  "Example Corp's chief does not recall the meeting", 'Instagram takeover with a singer at Example Corp',
]) test(`no event: ${title}`, () => assert.deepEqual(eventOf(title, []), { type: null, direction: 0 }));

test('what may come points nowhere yet', () => assert.deepEqual(eventOf('Example Corp may suspend its dividend', []), { type: 'dividend_cut', direction: 0 }));
test("a hack counts as one of the coins' only where coins are spoken of", () => {
  assert.equal(eventOf('Hackers strike Example Corp', []).type, 'cyber');
  assert.equal(eventOf('Hackers strike Example', ['ECON_BITCOIN']).type, 'hack');
});
test('a flaw in what a company makes is no attack on the company', () => assert.deepEqual(eventOf('Example Corp uncovers ransomware gang', []), { type: 'cyber', direction: 0 }));
