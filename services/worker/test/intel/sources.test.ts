// docs/36-intelligence.md section 1: what is read from SEC and from the offices, in the format they document. Names, people and figures are invented.
import { expect, test } from 'vitest';
import { eventsOf } from '../../src/intel/sec.ts';
import { ProviderClient } from '../../src/providers/client.ts';
import { Edgar, readSubmission } from '../../src/providers/edgar.ts';
import type { Endpoint } from '../../src/providers/endpoints.ts';
import { SAMPLES, fakeProviders, type FakeAnswer } from '../../src/providers/fake.ts';
import { Macro } from '../../src/providers/macro.ts';
import { readOwnership } from '../../src/providers/ownership.ts';
import { pageText } from '../../src/providers/page.ts';
import { makeEnv } from '../helpers.ts';

let now = Date.parse('2026-12-30T10:00:00Z');
const using = (over: Partial<Record<Endpoint, FakeAnswer>> = {}): ProviderClient => new ProviderClient(makeEnv(), { transport: fakeProviders(over), clock: { now: () => now, sleep: async ms => { now += ms; } } });
const says = (text: string): FakeAnswer => () => new Response(text);

const v = (tag: string, value: string | null, note?: string): string => `<${tag}>${value === null ? '' : `<value>${value}</value>`}${note ? `<footnoteId id="${note}"/>` : ''}</${tag}>`;
const trade = (code: string, qty: string, price: string | null, o: { kind?: string; note?: string; day?: string; after?: string } = {}): string => { const t = `${o.kind ?? 'nonDerivative'}Transaction`; return `<${t}>${v('securityTitle', 'Common Stock')}${v('transactionDate', o.day ?? '2026-12-29')}<transactionCoding><transactionFormType>4</transactionFormType><transactionCode>${code}</transactionCode></transactionCoding><transactionAmounts>${v('transactionShares', qty)}${v('transactionPricePerShare', price, o.note)}</transactionAmounts><postTransactionAmounts>${v('sharesOwnedFollowingTransaction', o.after ?? '10')}</postTransactionAmounts></${t}>`; };
const form4 = (trades: string, o: { type?: string; relation?: string; box?: string; notes?: string; more?: string } = {}): string => `<?xml version="1.0"?><ownershipDocument><schemaVersion>X0508</schemaVersion><documentType>${o.type ?? '4'}</documentType><issuer><issuerCik>0000000001</issuerCik><issuerName>Alpha &amp; Example Inc</issuerName></issuer><reportingOwner><reportingOwnerId><rptOwnerCik>99</rptOwnerCik><rptOwnerName>EXAMPLE PERSON A</rptOwnerName></reportingOwnerId><reportingOwnerRelationship>${o.relation ?? '<isDirector>true</isDirector>'}</reportingOwnerRelationship></reportingOwner>${o.more ?? ''}${o.box === undefined ? '' : `<aff10b5One>${o.box}</aff10b5One>`}<nonDerivativeTable>${trades}</nonDerivativeTable><footnotes>${o.notes ?? ''}</footnotes></ownershipDocument>`;

test('a Form 4 becomes a line for each trade, with who, what kind, how much in cents, and what is held after', () => {
  const got = readOwnership(form4(trade('P', '1,000'.replace(',', ''), '101.255', { after: '11000' }) + trade('S', '3', '0.333') + trade('F', '5.5', '20'), { relation: '<isDirector>1</isDirector><isOfficer>1</isOfficer><officerTitle>President &amp; CEO</officerTitle>', box: '0' }));
  expect(got).toMatchObject({ issuer: '0000000001', amended: false, bad: 0 });
  expect(got.lines[0]).toEqual({ line: 0, personKey: '0000000099', person: 'EXAMPLE PERSON A', role: 'ceo', title: 'President & CEO', kind: 'buy', code: 'P', planned: 0, qty: '1000', price: '101.255', valueCents: 10_125_500, heldAfter: '11000', tradedOn: '2026-12-29' });
  expect(got.lines.map(l => [l.kind, l.valueCents])).toEqual([['buy', 10_125_500], ['sale', 100], ['tax', 11_000]]);
});

test.each([
  ['A', {}, 'award'], ['M', {}, 'option'], ['G', {}, 'gift'], ['J', {}, 'other'], ['S', { kind: 'derivative' }, 'option'], ['P', { note: 'F1' }, 'private'],
])('a trade with code %s and %o is "%s"', (code, o, kind) => expect(readOwnership(form4(trade(code, '1', '1', o), { notes: '<footnote id="F1">Bought in a privately negotiated transaction.</footnote>' })).lines[0]!.kind).toBe(kind));

test('whether a plan had set the trade: the box, or else a note that says so, or else nobody knows', () => {
  const planned = (box?: string, note = 'Under a Rule 10b5-1 trading plan.'): unknown => readOwnership(form4(trade('S', '1', '1', { note: 'F1' }), { ...(box !== undefined && { box }), notes: `<footnote id="F1">${note}</footnote>` })).lines[0]!.planned;
  expect([planned('1', 'x'), planned('true', 'x'), planned('0'), planned(undefined), planned(undefined, 'By a trust.')]).toEqual([1, 1, 0, 1, null]);
});

test('who somebody is, an amended form, a missing price, and what is no Form 4', () => {
  const role = (relation: string): unknown => readOwnership(form4(trade('P', '1', '1'), { relation })).lines[0]!.role;
  expect([role('<isOfficer>1</isOfficer><officerTitle>Chief Financial Officer</officerTitle>'), role('<isOfficer>1</isOfficer><officerTitle>SVP</officerTitle>'), role('<isTenPercentOwner>1</isTenPercentOwner>'), role('<isOther>1</isOther>')]).toEqual(['cfo', 'officer', 'owner', 'other']);
  const got = readOwnership(form4(trade('P', '1', null) + trade('P', 'many', '1'), { type: '4/A' }));
  expect([got.amended, got.bad, got.lines.map(l => [l.price, l.valueCents])]).toEqual([true, 1, [[null, null]]]);
  for (const xml of ['<html></html>', form4('', { type: '3' }), form4('').replace('<rptOwnerCik>99</rptOwnerCik>', '')]) expect(() => readOwnership(xml)).toThrow();
});

const submission = (documents: [string, string][], accepted = '20261230163005'): string => `<SEC-DOCUMENT>x.txt : 20261230\n<SEC-HEADER>x\n<ACCEPTANCE-DATETIME>${accepted}\n</SEC-HEADER>\n${documents.map(([type, text], k) => `<DOCUMENT>\n<TYPE>${type}\n<SEQUENCE>${k + 1}\n<FILENAME>d${k}.htm\n<TEXT>\n${text}\n</TEXT>\n</DOCUMENT>\n`).join('')}</SEC-DOCUMENT>`;
/** `asked`: how many pieces were read of it. */
const streamed = (text: string, size: number): { body: ReadableStream<Uint8Array>; asked: () => number } => { const bytes = new TextEncoder().encode(text); let at = 0, n = 0; return { asked: () => n, body: new ReadableStream({ pull(c) { n++; if (at >= bytes.length) c.close(); else { c.enqueue(bytes.slice(at, at + size)); at += size; } } }, { highWaterMark: 0 }) }; };

test.each([7, 100, 100_000])('of a filing its first page and its first exhibit 99 are read, in pieces of %i, and nothing after them', async size => {
  const long = `<p>Alpha’s words</p>${'x'.repeat(2000)}`, { body, asked } = streamed(submission([['8-K', long], ['EX-10.1', 'a contract'], ['EX-99.1', '<p>The release</p>'], ['EX-99.2', 'slides'], ['GRAPHIC', 'y'.repeat(60_000)]]), size), got = await readSubmission(body, true);
  expect(got.filedAt).toBe('2026-12-30T21:30:05.000Z'.replace(':05.', ':00.')); // New York's clock, to the minute
  expect(got.documents.map(d => [d.type, d.text.trim(), d.cut])).toEqual([['8-K', long, false], ['EX-99.1', '<p>The release</p>', false]]);
  if (size === 100) expect(asked()).toBeLessThan(40);
});
test('a filing without a release ends where the figures for machines begin; a Form 4 is its first page; what is no filing is refused', async () => {
  expect((await readSubmission(streamed(submission([['8-K', 'a'], ['EX-101.SCH', 'b'], ['EX-99.1', 'c']]), 50).body, true)).documents).toHaveLength(1);
  expect((await readSubmission(streamed(submission([['4', '<XML></XML>'], ['EX-99', 'a note']]), 50).body, false)).documents.map(d => d.type)).toEqual(['4']);
  for (const text of ['<html>Undeclared Automated Tool</html>', submission([]), submission([['8-K', 'a']], 'x')]) await expect(readSubmission(streamed(text, 50).body, true)).rejects.toThrow('not a submission');
});

test("SEC's list of a day: our companies' three forms, each once, and how many lines there were", async () => {
  const line = (cik: string, form: string, n: string): string => `${cik}|EXAMPLE|${form}|20261230|edgar/data/${cik}/0000000001-26-0000${n}.txt`;
  const got = await new Edgar(using({ 'sec.index': says(['CIK|Company Name|Form Type|Date Filed|File Name', '---', line('1', '4', '10'), line('1', '4/A', '11'), line('1', '8-K', '12'), line('1', '10-Q', '13'), line('2', '6-K', '14'), line('3', '4', '10'), line('1', '424B2', '15'), 'odd|line'].join('\n')) })).filedOn('2026-12-30', new Set(['0000000001', '0000000002']));
  if (!got.ok) throw new Error('no answer');
  expect(got.total).toBe(7);
  expect(got.found.map(f => [f.cik, f.accession.slice(-2), f.form, f.amended])).toEqual([['0000000001', '10', '4', false], ['0000000001', '11', '4', true], ['0000000001', '12', '8-K', false], ['0000000002', '14', '6-K', false]]);
  const days = await new Edgar(using()).listedDays('2026-12-30');
  expect(days.ok && [...days.days]).toEqual(['2026-12-30']);
});
test("a company's own list: since a day, with an 8-K's numbers", async () => {
  const own = using({ 'sec.recent': () => Response.json(SAMPLES['sec.recent']) }), got = await new Edgar(own).recent('0000000001', '2026-12-30');
  expect(got).toMatchObject({ ok: true, bad: 0, found: [{ form: '4', items: null, accession: '0000000001-26-000020' }, { form: '8-K', items: '2.02,9.01', filedAt: got.ok ? got.fetchedAt : '' }] }); // SEC's time was ahead: it counts from when it was seen
  expect(await new Edgar(own).recent('0000000001', '2026-12-31')).toMatchObject({ found: [] });
});

test('what a filing alone says: one event a type, the heaviest, and nothing for a number that says nothing', () => {
  expect(eventsOf('2.02,9.01')).toMatchObject([{ type: 'earnings', direction: 0, weight: 2 }]);
  expect(eventsOf('2.06,4.01,4.02')).toMatchObject([{ type: 'accounting', direction: -1, weight: 3 }]);
  expect(eventsOf('4.01,4.02')[0]!.detail).toContain('; ');
  expect([eventsOf('7.01,9.01'), eventsOf(null), eventsOf('')]).toEqual([[], [], []]);
});

test("a page's text is what a reader would see", () => {
  expect(pageText('<html><head><title>x</title></head><body><ix:header><ix:hidden>hidden 1</ix:hidden></ix:header><div style="display: none">hidden 2</div><script>bad()</script><p>Item&nbsp;2.02&#160; Results</p><table><tr><td>Sales</td><td>1&thinsp;234</td></tr></table>Alpha&rsquo;s &ldquo;year&rdquo;<br>ends &lt;b&gt;</body></html>')).toBe('Item 2.02 Results\nSales 1 234\nAlpha’s “year”\nends <b>');
});

test('the mood of the coin market, by day; an odd value is no mood', async () => {
  expect(await new Macro(using()).fearAndGreed(2)).toMatchObject({ bad: 0, rows: [{ day: '2026-12-31', value: 30, label: 'Fear' }, { day: '2026-12-30', value: 24, label: 'Extreme Fear' }] });
  expect(await new Macro(using({ 'alternative.fear_greed': () => Response.json({ data: [{ value: '101', value_classification: 'x', timestamp: '1798675200' }, { value: '', value_classification: 'x', timestamp: '1798675200' }] }) })).fearAndGreed(2)).toMatchObject({ rows: [], bad: 2 });
  expect(await new Macro(using({ 'alternative.fear_greed': () => Response.json({}) })).fearAndGreed(2)).toMatchObject({ rows: [], bad: 1 });
});
test("the Treasury's yields, by the names of its columns, and a column that is empty on a day is left out", async () => {
  const got = await new Macro(using()).yields('2026');
  expect(got).toMatchObject({ bad: 0 });
  expect(got.ok && got.rows.slice(0, 4)).toEqual([['us_yield_3m', '3.65'], ['us_yield_2y', '3.46'], ['us_yield_10y', '4.12'], ['us_yield_30y', '4.81']].map(([series, value]) => ({ series, value, period: '2026-12-30', unit: 'percent' })));
  expect(await new Macro(using({ 'treasury.yields': says('Date,"3 Mo","2 Yr","10 Yr","30 Yr"\n12/30/2026,3.65,,4.12,N/A\n12/29/2026,3.65,,4.12,\n') })).yields('2026')).toMatchObject({ bad: 1, rows: [{ series: 'us_yield_3m' }, { series: 'us_yield_10y' }] });
  expect(await new Macro(using({ 'treasury.yields': says('<html>') })).yields('2026')).toMatchObject({ rows: [], bad: 1 });
});
test('what the Fed and the BEA published, with the time in UTC and the day of the next one', async () => {
  expect(await new Macro(using()).fedReleases()).toMatchObject({ bad: 0, rows: [{ title: 'An example statement', at: '2026-12-09T19:00:00.000Z' }] });
  expect(await new Macro(using()).economicReleases()).toMatchObject({ bad: 0, rows: [{ name: 'GDP', at: '2026-12-23T13:30:00.000Z', next: '2027-01-28T13:30:00.000Z', period: 'Q3 2026', change: '2.1' }] });
});
test("the BLS's figures: a level, a difference, a change in twelve months; a month that is missing has none", async () => {
  const months = (id: string, values: Record<string, string>): FakeAnswer => () => Response.json({ status: 'REQUEST_SUCCEEDED', Results: { series: [{ seriesID: id, data: Object.entries(values).map(([m, value]) => ({ year: m.slice(0, 4), period: `M${m.slice(5)}`, value })) }] } });
  expect(await new Macro(using()).laborFigures('us_unemployment')).toMatchObject({ bad: 1, rows: [{ period: '2026-11', value: '4.6' }] });
  expect(await new Macro(using({ 'bls.series': months('CES0000000001', { '2026-11': '159500', '2026-10': '159564', '2026-08': '159000' }) })).laborFigures('us_payrolls')).toMatchObject({ rows: [{ period: '2026-11', value: '-64' }] });
  expect(await new Macro(using({ 'bls.series': months('CUUR0000SA0', { '2026-11': '324.122', '2025-11': '315.493', '2025-13': '1' }) })).laborFigures('us_cpi')).toMatchObject({ rows: [{ period: '2026-11', value: '2.7', unit: 'percent in 12 months' }] });
  expect(await new Macro(using({ 'bls.series': () => Response.json({ status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold'], Results: {} }) })).laborFigures('us_cpi')).toMatchObject({ ok: false, drop: { reason: 'allowance', status: 200 } });
  expect(await new Macro(using({ 'bls.series': () => Response.json({ status: 'REQUEST_NOT_PROCESSED', message: [], Results: {} }) })).laborFigures('us_cpi')).toMatchObject({ ok: false, drop: { reason: 'refused', status: 200 } });
});

test('a page or a form of signs that are never closed is gone through once: a million characters take no time worth telling', async () => {
  const full = (sign: string): string => sign.repeat(Math.ceil(1_000_000 / sign.length));
  for (const sign of ['<', '<p ', '<!--', '<style>', '<div style="display: none">', '<p display:', '<ix:header>']) expect(pageText(`<p>Item 2.02 Results.</p>${full(sign)}`)).toContain('Item 2.02 Results.');
  for (const tag of ['<nonDerivativeTransaction>', '<value>', '<footnote id="F1">']) expect(readOwnership(form4(trade('P', '1', '1')) + full(tag)).lines).toHaveLength(1);
  expect((await readSubmission(new Response(`<ACCEPTANCE-DATETIME>20261230160500\n<DOCUMENT>\n<TYPE>8-K\n<TEXT>\n${full('<p>')}<p>end</p></TEXT></DOCUMENT>`).body!, false)).documents).toMatchObject([{ cut: true }]);
}, 4000);
test('what a page hides is gone, up to the first tag that closes it; what is never closed hides nothing', () => {
  expect(pageText('<p>one</p><!-- a <p>note</p> --><STYLE type="x">p { }</style ><div class="a" style="color:red; DISPLAY:none">two</div><p>three</p>')).toBe('one\nthree');
  expect(pageText('<p>one <!-- two</p><p style="display:none">three<p>four</p>five')).toBe('one <!-- two\nfive');
  expect(pageText('<p>3 < 4 and <b>5 > 4</b></p>')).toBe('3 < 4 and 5 > 4');
});
