import type { Lesson } from '../paths.ts';
import { FourPrices, LongWick, TenCandles } from '../pictures-one.tsx';
import { TryCandle } from '../try-candle.tsx';

export default {
  id: 'candles', title: 'Candles', more: 'verdicts/one-name', keep: 'A candle shows a day’s first, last, highest and lowest price.',
  cards: [
    { kind: 'say', title: 'One day, four prices', text: 'A line shows one price a day. A candle shows four: the first, the last, the highest and the lowest.', picture: { Own: FourPrices } },
    { kind: 'try', Play: TryCandle, title: 'Move the close', text: 'The day opened at $100. Where did it end?' },
    { kind: 'say', title: 'The thin lines', text: 'They are called wicks. A long one on top means that the price was up there during the day, and came back.', picture: { Own: LongWick } },
    { kind: 'say', title: 'In Pentad', text: 'Tap the candle sign under a chart to see them. They are for your eye: none of Pentad’s checks reads their shapes.', picture: { Own: TenCandles } },
    { kind: 'ask', title: 'A candle is red. What happened that day?', answers: ['It closed lower than the day before', 'It closed below where it opened', 'More people sold than bought'], right: 1, why: 'The colour compares the day’s last price with its first. The day before isn’t in it.' },
    { kind: 'ask', title: 'A candle has a long wick on top. What does it tell you?', answers: ['The price rose, then came back', 'The price is about to rise', 'It closed at its highest price'], right: 0, why: 'The top of the wick is the day’s highest price. By the end of the day the price was lower again.' },
  ],
} satisfies Lesson;
