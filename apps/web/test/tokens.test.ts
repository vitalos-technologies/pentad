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
test('no font is named by hand outside @font-face, and every weight in use is a file here', () => {
  for (const [f, text] of css) for (const [, value] of text.replace(/@font-face \{[^}]*\}/g, '').matchAll(/font-family:\s*([^;}]+)/g)) expect(value, f).toMatch(/^var\(--font-(ui|display)\)\s*$/);
  const base = css.find(([f]) => f.endsWith('base.css'))![1];
  expect([...base.matchAll(/font-family: (\w+); font-weight: (\d+)/g)].map(m => `${m[1]} ${m[2]}`)).toEqual(['Figtree 400', 'Figtree 500', 'Figtree 600', 'Figtree 700', 'Figtree 800', 'Montserrat 700', 'Montserrat 800']);
});
test('every token a style asks for exists', () => {
  const tokens = fs.readFileSync(path.join(src, '../../../design/tokens.css'), 'utf8');
  for (const [f, text] of files) for (const [, name] of text.matchAll(/var\((--[a-z0-9-]+)\)/g)) expect(tokens, `${f}: ${name}`).toContain(`${name}:`);
});
test('nothing is loaded from another site', () => {
  for (const [f, text] of [...files, ['index.html', fs.readFileSync(path.join(src, '../index.html'), 'utf8')] as const]) expect(text, f).not.toMatch(/https?:\/\//);
});
