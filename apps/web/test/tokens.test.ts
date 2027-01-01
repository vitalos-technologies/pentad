// APP-002 and APP-003: colours, radii and fonts come from design/tokens.json, and no font host is ever asked.
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const src = path.join(import.meta.dirname, '../src');
const files = (fs.readdirSync(src, { recursive: true }) as string[]).filter(f => /\.(css|tsx?|js)$/.test(f)).map(f => [f, fs.readFileSync(path.join(src, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')] as const);
const css = files.filter(([f]) => f.endsWith('.css'));

test('no colour is written by hand', () => {
  for (const [f, text] of files) expect(text.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|lab)a?\(|(?:color|background|fill|stroke):\s*(?:white|black|red|green|blue|grey|gray)\b/i), f).toBeNull();
});
test('no radius is written by hand, but for circles', () => {
  for (const [f, text] of css) for (const [, value] of text.matchAll(/border-radius:\s*([^;}]+)/g)) expect(value, f).toMatch(/^(var\(--r-[a-z]+\)|50%)\s*$/);
});
test('no font is named by hand outside @font-face, every weight in use has a letter here, and none is heavier than 600 (APP-295)', () => {
  for (const [f, text] of css) for (const [, value] of text.replace(/@font-face \{[^}]*\}/g, '').matchAll(/font-family:\s*([^;}]+)/g)) expect(value, f).toMatch(/^var\(--font-(ui|display)\)\s*$/);
  const base = css.find(([f]) => f.endsWith('base.css'))![1];
  const faces = [...base.matchAll(/font-family: (\w+); font-weight: (\d+)(?: (\d+))?;[^}]*?\/(\w+)-latin-(\d+)-normal/g)].map(m => ({ family: m[1]!, from: Number(m[2]), to: Number(m[3] ?? m[2]), file: m[4]!, drawn: Number(m[5]) }));
  expect(faces.map(f => `${f.family} ${f.from}-${f.to}: ${f.file} ${f.drawn}`)).toEqual(['Figtree 400-500: figtree 400', 'Figtree 600-600: figtree 500', 'Figtree 700-900: figtree 600', 'Montserrat 600-900: montserrat 600']);
  // A weight without a letter of its own would be made by the browser, which smears the next one.
  const used = new Set(css.flatMap(([, text]) => [...text.replace(/@font-face \{[^}]*\}/g, '').matchAll(/font-weight:\s*(\d+)/g)].map(m => Number(m[1]))));
  expect([...used].filter(w => !faces.some(f => f.family === 'Figtree' && f.from <= w && w <= f.to))).toEqual([]);
  expect(css.filter(([f, text]) => !f.endsWith('base.css') && text.includes('@font-face')).map(([f]) => f)).toEqual([]);
});
test('every token a style asks for exists, or is set by a style of ours', () => {
  const tokens = [fs.readFileSync(path.join(src, '../../../design/tokens.css'), 'utf8'), ...css.map(([, text]) => text)].join('\n');
  for (const [f, text] of files) for (const [, name] of text.matchAll(/var\((--[a-z0-9-]+)\)/g)) expect(tokens, `${f}: ${name}`).toContain(`${name}:`);
});
test('nothing is loaded from another site', () => {
  for (const [f, text] of [...files, ['index.html', fs.readFileSync(path.join(src, '../index.html'), 'utf8')] as const]) expect(text, f).not.toMatch(/https?:\/\//);
});

/** The contrast of two colours, as WCAG 2.2 counts it. */
const contrast = (a: string, b: string): number => {
  const light = (hex: string): number => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, k) => sum + v * [0.2126, 0.7152, 0.0722][k]!, 0);
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
test('every colour of text can be read on every surface, the ones a browser cannot judge by itself included (APP-010)', () => {
  const tokens = Object.fromEntries([...fs.readFileSync(path.join(src, '../../../design/tokens.css'), 'utf8').matchAll(/(--[a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(m => [m[1]!, m[2]!]));
  expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
  const pairs = [
    ...['--bg', '--surface', '--surface-2', '--surface-3', '--bar-bg', '--nav-bg', '--pill-paper-bg'].flatMap(on => ['--text', '--text-2', '--text-3', '--nav-inactive', '--lime', '--lime-text', '--mint', '--coral', '--amber', '--purple', '--cyan', '--blue-text'].map(t => [t, on] as const)),
    ['--on-lime', '--lime'], ['--on-mint', '--mint'], ['--on-coral', '--coral'], ['--on-amber', '--amber'], ['--pill-hold-text', '--pill-hold'],
  ] as const;
  expect(pairs.filter(([text, on]) => !(contrast(tokens[text]!, tokens[on]!) >= 4.5)).map(p => p.join(' on '))).toEqual([]);
});
test('the app is React and our own packages: no chart library is loaded, on any screen (APP-011)', () => {
  const own = JSON.parse(fs.readFileSync(path.join(src, '../package.json'), 'utf8')) as { dependencies: Record<string, string> };
  expect(Object.keys(own.dependencies)).toEqual(['@pentad/core', '@pentad/shared', 'react', 'react-dom']);
  const from = files.filter(([f]) => /\.tsx?$/.test(f)).flatMap(([, text]) => [...text.matchAll(/(?:from|import)\s*\(?\s*'([^'.\s,][^'\s]*)'/g)].map(m => m[1]!));
  expect([...new Set(from.filter(f => !/^(react|react-dom|@pentad)(\/|$)/.test(f)))]).toEqual([]);
});
test('every picture is one of our own signs or a story\'s own picture: a name is drawn as its first letter (CMP-008)', () => {
  const code = files.filter(([f]) => f.endsWith('.tsx'));
  const signs = code.flatMap(([, text]) => [...text.matchAll(/from '([^']+\.(?:svg|png|jpe?g|webp|gif)[^']*)'/g)].map(m => m[1]!));
  expect(signs.length).toBeGreaterThan(40);
  expect(signs.filter(s => !s.startsWith('../../../../design/reference/icons/'))).toEqual([]);
  expect(code.filter(([, text]) => /<(?:img|image|picture|object|embed|iframe)\b/.test(text)).map(([f]) => f)).toEqual(['screens/market-news.tsx']);
  for (const [f, text] of css) expect([...text.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]).filter(u => !/\.woff2/.test(u!)), f).toEqual([]);
});
