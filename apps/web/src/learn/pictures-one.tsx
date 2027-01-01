// The drawings of "First steps" and "Read a chart". Every price in them is invented.
import type { ReactNode } from 'react';
import { dollars } from './sketch.tsx';

type Point = readonly [x: number, y: number];
const line = (points: readonly Point[]): string => points.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
/** Values drawn into a box, from the lowest to the highest unless told otherwise. */
const into = (values: readonly number[], [x, y, w, h]: readonly [number, number, number, number], low = Math.min(...values), high = Math.max(...values)): Point[] => values.map((v, k) => [x + (k / (values.length - 1)) * w, y + (1 - (v - low) / (high - low)) * h]);
const Pic = ({ says, children }: { says: string; children: ReactNode }) => <svg className="sketch" viewBox="0 0 340 214" role="img" aria-label={says}>{children}</svg>;
const Word = ({ x, y, at = 'middle', tone = 'var(--text-2)', children }: { x: number; y: number; at?: 'start' | 'middle' | 'end'; tone?: string; children: string }) => <text x={x} y={y} textAnchor={at} style={{ fill: tone }}>{children}</text>;
const Trace = ({ points, tone = 'currentColor', dash }: { points: readonly Point[]; tone?: string; dash?: string }) => <path d={line(points)} fill="none" stroke={tone} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dash} />;
const Faint = ({ d }: { d: string }) => <path d={d} fill="none" stroke="var(--text-3)" strokeWidth="1.2" strokeDasharray="5 5" />;

/** NOVA in a hundred pieces, and one of them taken out. */
export const Pieces = () => (
  <Pic says="A company drawn as 100 equal pieces. One piece is taken out: one share.">
    <Word x={113} y={20} tone="var(--text)">NOVA, a made-up company</Word>
    {Array.from({ length: 100 }, (_, k) => [k % 10, Math.floor(k / 10)] as const).map(([a, b]) => {
      const out = a === 9 && b === 4;
      return <rect key={`${a} ${b}`} x={34 + a * 16} y={34 + b * 16} width="13" height="13" rx="3" fill={out ? 'none' : 'currentColor'} opacity={out ? 1 : 0.34} stroke={out ? 'currentColor' : 'none'} strokeDasharray="3 3" />;
    })}
    <Faint d="M196 104.5 H242" />
    <rect x="248" y="84" width="41" height="41" rx="8" fill="currentColor" />
    <Word x={268} y={148} tone="var(--text)">One share</Word>
  </Pic>
);

/** The same share, sold higher or lower. */
export const TwoEnds = () => {
  const up = [100, 101, 99, 103, 106, 104, 109, 113, 111, 116, 120], down = [100, 101, 99, 97, 98, 93, 90, 92, 86, 83, 80], box = [24, 40, 292, 134] as const;
  const ends = (v: readonly number[], tone: string) => { const p = into(v, box, 80, 120), [x, y] = p.at(-1)!; return <><Trace points={p} tone={tone} /><circle cx={x} cy={y} r="5.5" fill={tone} /></>; };
  return (
    <Pic says="A share bought at $100. One line leads up to $120, a gain of $20. The other leads down to $80, a loss of $20.">
      <Faint d="M14 107 H326" />{ends(up, 'var(--mint)')}{ends(down, 'var(--coral)')}<Trace points={into(up, box, 80, 120).slice(0, 3)} tone="var(--text-2)" />
      <Word x={14} y={84} at="start">You pay $100</Word>
      <Word x={326} y={24} at="end" tone="var(--mint)">$120: you gain $20</Word><Word x={326} y={200} at="end" tone="var(--coral)">$80: you lose $20</Word>
    </Pic>
  );
};

/** A coin is an entry in a list that many computers keep. */
export const SameList = () => {
  const at: readonly Point[] = [[58, 50], [170, 40], [282, 50], [104, 138], [236, 138]];
  return (
    <Pic says="Five computers, joined to one another. Each keeps the same list, and the same entry in it is yours.">
      {at.flatMap(([a, b], k) => at.slice(k + 1).map(([c, d]) => <path key={`${a} ${c}`} d={`M${a} ${b} L${c} ${d}`} stroke="var(--text-3)" strokeWidth="1.2" opacity=".6" />))}
      {at.map(([x, y]) => <g key={x}><rect x={x - 28} y={y - 26} width="56" height="52" rx="8" fill="var(--surface)" stroke="var(--text-3)" strokeWidth="1.6" />{[-14, -4, 6, 16].map((up, k) => <rect key={up} x={x - 19} y={y + up - 3} width={[34, 38, 28, 36][k]} height="5" rx="2.5" fill={k === 1 ? 'currentColor' : 'var(--text-3)'} opacity={k === 1 ? 1 : 0.5} />)}</g>)}
      <rect x="76" y="188" width="24" height="6" rx="3" fill="currentColor" /><Word x={110} y={196} at="start" tone="var(--text)">Your coin, in every copy</Word>
    </Pic>
  );
};

/** Six days: a share stands still at night and at the weekend, a coin never does. */
export const NeverCloses = () => {
  const coin = [50, 58, 41, 62, 70, 55, 66, 84, 72, 47, 30, 38, 22, 45, 61, 52, 74, 90, 79, 64, 71, 58, 66, 80], days = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'];
  const share: Record<number, readonly number[]> = { 0: [150, 147, 149, 146], 1: [147, 149, 145, 146], 4: [143, 146, 144, 148], 5: [146, 143, 145, 141] };
  return (
    <Pic says="Six days. The price of a share moves in the daytime from Monday to Friday only. The price of a coin moves all the time, also on Saturday and Sunday, and swings more.">
      <rect x="118" y="6" width="104" height="180" rx="8" fill="var(--text-3)" opacity=".14" />
      <Word x={14} y={20} at="start" tone="var(--text)">A coin</Word><Trace points={into(coin, [14, 32, 312, 68])} />
      <Word x={14} y={130} at="start" tone="var(--text)">A share</Word>{Object.entries(share).map(([k, v]) => <Trace key={k} points={into(v, [14 + Number(k) * 52 + 13, 146, 28, 14], 141, 150)} tone="var(--text-2)" />)}
      {days.map((d, k) => <Word key={d} x={40 + k * 52} y={204}>{d}</Word>)}
    </Pic>
  );
};

/** One buyer, one seller, one price. */
export const Agreed = () => (
  <Pic says="A buyer says: I’ll pay $100. A seller says: I’ll take $100. The price is $100.">
    {([[82, 'I’ll pay $100', 'Buyer'], [258, 'I’ll take $100', 'Seller']] as const).map(([x, says, who]) => (
      <g key={who}>
        <path d={`M${x - 62} 14 h124 a10 10 0 0 1 10 10 v24 a10 10 0 0 1 -10 10 h-54 l-8 12 l-8 -12 h-54 a10 10 0 0 1 -10 -10 v-24 a10 10 0 0 1 10 -10 Z`} fill="var(--surface)" stroke="var(--text-3)" strokeWidth="1.4" /><Word x={x} y={41} tone="var(--text)">{says}</Word>
        <circle cx={x} cy="98" r="15" fill="var(--text-3)" /><path d={`M${x - 28} 154 a28 32 0 0 1 56 0 Z`} fill="var(--text-3)" /><Word x={x} y={178}>{who}</Word>
      </g>
    ))}
    <Faint d="M116 134 H128 M212 134 H224" /><rect x="130" y="114" width="80" height="40" rx="12" fill="currentColor" /><text x="170" y="140" textAnchor="middle" style={{ fill: 'var(--on-lime)', stroke: 'none', fontSize: 17, fontWeight: 800 }}>$100</text>
    <Word x={170} y={178} tone="var(--text)">The price</Word>
  </Pic>
);

/** Who is keener moves the price. */
export const Keener = () => (
  <Pic says="On the left six want to buy and two to sell, and the price goes up. On the right two want to buy and six to sell, and the price goes down.">
    {([[14, 6, 2, true], [180, 2, 6, false]] as const).map(([x, buy, sell, up]) => {
      const tone = up ? 'var(--mint)' : 'var(--coral)', row = (n: number, y: number) => Array.from({ length: n }, (_, k) => <circle key={k} cx={x + 23 + k * 20} cy={y} r="7" fill="currentColor" opacity={n > 2 ? 1 : 0.5} />);
      return (
        <g key={x}>
          <rect x={x} y="6" width="146" height="202" rx="12" fill="none" stroke="var(--border)" strokeWidth="1.4" />
          <Word x={x + 16} y={32} at="start">Want to buy</Word>{row(buy, 49)}<Word x={x + 16} y={86} at="start">Want to sell</Word>{row(sell, 103)}
          <path d={up ? `M${x + 36} 188 V140 M${x + 20} 156 L${x + 36} 139 L${x + 52} 156` : `M${x + 36} 139 V187 M${x + 20} 171 L${x + 36} 188 L${x + 52} 171`} fill="none" stroke={tone} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /><Word x={x + 64} y={168} at="start" tone={tone}>{up ? 'Price up' : 'Price down'}</Word>
        </g>
      );
    })}
  </Pic>
);

/** The prices are the market's, the note is not. */
export const Pretend = () => (
  <Pic says="On the left a line of real prices. On the right a banknote with a dashed edge: pretend money.">
    <Trace points={into([100, 103, 101, 106, 104, 109, 107, 112, 110, 115], [22, 58, 124, 78])} /><Word x={84} y={184} tone="var(--text)">Real prices</Word>
    <rect x="184" y="56" width="136" height="82" rx="10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeDasharray="7 6" /><circle cx="252" cy="97" r="25" fill="currentColor" opacity=".16" /><text x="252" y="103" textAnchor="middle" style={{ fill: 'currentColor', stroke: 'none', fontSize: 17, fontWeight: 800 }}>$100</text>
    <Word x={252} y={184} tone="var(--text)">Pretend money</Word>
  </Pic>
);

/** What practice is kinder about. */
export const Kinder = () => (
  <Pic says="Paper compared with real. Orders fill: easily, not always. Costs: none, some. A loss is: a number, your money.">
    <Word x={176} y={32} tone="currentColor">On paper</Word><Word x={280} y={32} tone="var(--text)">For real</Word>
    {([['Orders fill', 'Easily', 'Not always'], ['Costs', 'None', 'Some'], ['A loss is', 'A number', 'Your money']] as const).map(([what, paper, real], k) => (
      <g key={what}><path d={`M14 ${50 + k * 52} H326`} stroke="var(--divider)" strokeWidth="1" /><Word x={14} y={81 + k * 52} at="start">{what}</Word><Word x={176} y={81 + k * 52} tone="var(--text)">{paper}</Word><Word x={280} y={81 + k * 52} tone="var(--text)">{real}</Word></g>
    ))}
  </Pic>
);

/** One point of the line, and where to read it off. */
export const OnePoint = () => {
  const p = into([98, 100, 99, 102, 101, 104, 103, 106, 105, 108, 107], [62, 40, 254, 116]), [x, y] = p[5]!;
  return (
    <Pic says="A line of prices, with the time below and the price at the side. One point of it: $104 on 12 May.">
      <path d="M62 26 V176 H326" fill="none" stroke="var(--text-3)" strokeWidth="1.4" /><Faint d={`M62 ${y.toFixed(1)} H${x} V176`} />
      <Trace points={p} /><circle cx={x} cy={y} r="6.5" fill="var(--bg)" stroke="currentColor" strokeWidth="3" />
      <Word x={62} y={16}>Price</Word><Word x={54} y={y + 4} at="end" tone="var(--text)">$104</Word><Word x={x} y={196} tone="var(--text)">12 May</Word><Word x={326} y={196} at="end">Time</Word>
    </Pic>
  );
};

/** The same figures on two scales. */
export const TwoScales = () => {
  const v = [100, 100.8, 100.4, 101.6, 102.4, 102, 103.2, 104];
  return (
    <Pic says="NOVA goes from $100 to $104, drawn twice. On a scale from $0 to $120 it looks flat. On a scale from $99 to $105 it looks steep.">
      {([[14, 0, 120, 'Looks flat'], [186, 99, 105, 'Looks steep']] as const).map(([x, low, high, says]) => (
        <g key={x}><path d={`M${x + 38} 24 V166 H${x + 140}`} fill="none" stroke="var(--text-3)" strokeWidth="1.4" /><Trace points={into(v, [x + 42, 24, 96, 142], low, high)} />
          <Word x={x + 32} y={30} at="end">{dollars(high)}</Word><Word x={x + 32} y={168} at="end">{dollars(low)}</Word><Word x={x + 89} y={194} tone="var(--text)">{says}</Word></g>
      ))}
    </Pic>
  );
};

/** From $140 to $98 in a year, and from $93.30 to $98 in its last week. */
export const StepBack = () => {
  const p = into([140, 143, 137, 139, 131, 134, 126, 128, 119, 122, 113, 116, 108, 104, 107, 99, 102, 96, 93.3, 98], [20, 30, 292, 142]), [a, b] = [p.at(-2)!, p.at(-1)!];
  return (
    <Pic says="A price that falls by 30% over a year. In the last week, marked, it rises by 5%.">
      <Trace points={p} tone="var(--text-2)" /><rect x={a[0] - 9} y={b[1] - 14} width="34" height={a[1] - b[1] + 28} rx="8" fill="none" stroke="currentColor" strokeWidth="1.6" /><Trace points={[a, b]} tone="var(--mint)" />
      <Word x={190} y={50} at="start" tone="var(--coral)">The year: −30%</Word><Word x={326} y={208} at="end" tone="var(--mint)">This week: +5%</Word>
    </Pic>
  );
};

/** One candle. Mint when it closed at or above where it opened, as on the app's own chart. */
export const Candle = ({ x, open, high, low, close, w, y }: { x: number; open: number; high: number; low: number; close: number; w: number; y: (v: number) => number }) => {
  const tone = close >= open ? 'var(--mint)' : 'var(--coral)';
  return <g><path d={`M${x} ${y(high).toFixed(1)} V${y(low).toFixed(1)}`} stroke={tone} strokeWidth={Math.max(1.6, w / 14)} strokeLinecap="round" /><rect x={x - w / 2} y={y(Math.max(open, close))} width={w} height={Math.max(3, Math.abs(y(open) - y(close)))} rx={Math.min(5, w / 6)} fill={tone} /></g>;
};

/** The four prices of a day. */
export const FourPrices = () => {
  const y = (v: number): number => 26 + (108 - v) * 13;
  return (
    <Pic says="A candle. The top of its thin line is the high, the top of its body the close, the bottom of its body the open, the bottom of its thin line the low.">
      <Candle x={66} open={98} high={108} low={95} close={105} w={52} y={y} />
      {([[108, 74, 'High: the highest price'], [105, 100, 'Close: the last price'], [98, 100, 'Open: the first price'], [95, 74, 'Low: the lowest price']] as const).map(([v, from, says]) => <g key={v}><Faint d={`M${from} ${y(v)} H148`} /><Word x={156} y={y(v) + 5} at="start" tone="var(--text)">{says}</Word></g>)}
    </Pic>
  );
};

/** A day, and the candle that is left of it. */
export const LongWick = () => {
  const y = (v: number): number => 34 + (108 - v) * 14, day = [100, 99, 101, 103, 107, 108, 105, 104, 102, 102.5, 101.5, 102];
  return (
    <Pic says="A day’s price goes from $100 up to $108 and back to $102. Beside it its candle: a short body with a long thin line above it.">
      <Faint d={`M150 ${y(108)} H264`} />
      <Trace points={into(day, [20, y(108), 210, y(99) - y(108)])} /><Candle x={278} open={100} high={108} low={99} close={102} w={36} y={y} />
      <Word x={117} y={18}>Up to $108</Word><Word x={125} y={194} tone="var(--text)">The day</Word><Word x={278} y={194} tone="var(--text)">Its candle</Word>
    </Pic>
  );
};

/** Ten days, as the app draws them. */
export const TenCandles = () => {
  const days = [[100, 103, 98.5, 102], [102, 104.5, 101, 103.5], [103.5, 104, 99.5, 100.5], [100.5, 102, 97, 98], [98, 101.5, 97.5, 101], [101, 105, 100.5, 104.5], [104.5, 107.5, 104, 106.5], [106.5, 107, 103.5, 104.5], [104.5, 109, 104, 108], [108, 110, 106.5, 109]] as const;
  return (
    <Pic says="Ten candles. Seven are green: they closed above where they opened. Three are red: they closed below.">
      {days.map(([open, high, low, close], k) => <Candle key={k} x={32 + k * 30.6} open={open} high={high} low={low} close={close} w={17} y={v => 14 + (110 - v) * 11.6} />)}
      <rect x="24" y="191" width="11" height="11" rx="3" fill="var(--mint)" /><Word x={42} y={201} at="start">Above its open</Word><rect x="190" y="191" width="11" height="11" rx="3" fill="var(--coral)" /><Word x={208} y={201} at="start">Below its open</Word>
    </Pic>
  );
};

/** Invented prices of 460 days: they rise in swings for 400, then fall. The first 200 only feed the averages. */
export const PRICES = Array.from({ length: 460 }, (_, k) => 100 + 0.12 * Math.min(k, 400) - 0.75 * Math.max(0, k - 400) + 5 * Math.sin(k / 9) + 2.5 * Math.sin(k / 3.7) + 1.5 * Math.sin(k / 1.9));
export const FROM = 200;
/** The average of the last `n` prices, for each day from FROM on. */
export const averages = (n: number): number[] => PRICES.slice(FROM).map((_, k) => PRICES.slice(FROM + k + 1 - n, FROM + k + 1).reduce((a, b) => a + b, 0) / n);

/** The price up to the top, and the average of 200 days under it. */
export const Calm = () => {
  const box = [14, 34, 312, 150] as const, price = PRICES.slice(FROM, 400), low = 105, high = Math.max(...price);
  return (
    <Pic says="A price that swings up and down as it rises. Its 200-day average rises below it as a calm line.">
      <Trace points={into(price, box, low, high)} /><Trace points={into(averages(200).slice(0, 200), box, low, high)} tone="var(--purple)" />
      <Word x={14} y={24} at="start" tone="currentColor">Price</Word><Word x={326} y={122} at="end" tone="var(--purple)">Average</Word>
    </Pic>
  );
};

/** Prices over bars of volume. `tall` is a day that is told apart. */
const Bars = ({ prices, volumes, tall, note, says }: { prices: readonly number[]; volumes: readonly number[]; tall?: number; note?: string; says: string }) => {
  const step = 312 / volumes.length, x = (k: number): number => 14 + (k + 0.5) * step, most = Math.max(...volumes);
  return (
    <Pic says={says}>
      <Word x={14} y={20} at="start" tone="currentColor">Price</Word><Trace points={into(prices, [x(0), 30, 312 - step, 72])} />
      {volumes.map((v, k) => <rect key={k} x={x(k) - step * 0.34} y={206 - (v / most) * 66} width={step * 0.68} height={(v / most) * 66} rx="2.5" fill={k === tall ? 'currentColor' : 'var(--text-3)'} opacity={k === tall ? 1 : 0.7} />)}
      <Word x={14} y={136} at="start">Volume</Word>{note && tall !== undefined && <Word x={x(tall) - 14} y={152} at="end" tone="var(--text)">{note}</Word>}
    </Pic>
  );
};
export const UnderTheLine = () => <Bars says="A line of prices, and under each day a bar: the taller the bar, the more shares were traded." prices={[100, 101, 100.5, 102, 103, 102, 103.5, 105, 104, 105.5, 106, 105, 107, 108]} volumes={[22, 26, 20, 34, 40, 28, 36, 52, 33, 44, 47, 30, 58, 66]} />;
export const TallBar = () => <Bars says="On one day the bar is four times as tall as the others, and the price drops." prices={[104, 105, 104.5, 105.5, 105, 106, 105.5, 106.5, 106, 98, 99, 98.5, 99.5, 99]} volumes={[14, 16, 13, 17, 15, 14, 16, 15, 17, 66, 30, 22, 18, 16]} tall={9} note="An unusual day" />;
