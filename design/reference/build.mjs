#!/usr/bin/env node
// Builds the design reference: design/tokens.css from design/tokens.json, one HTML file per mockup screen
// in design/reference/screens/, and an index page that shows all 20 side by side.
// Run: node design/reference/build.mjs   (no dependencies)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCREENS } from './src/screens.mjs';
import { nav } from './src/ui.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const design = path.join(here, '..');
const tokens = JSON.parse(fs.readFileSync(path.join(design, 'tokens.json'), 'utf8'));

const css = [':root {'];
for (const [k, v] of Object.entries(tokens.color)) css.push(`  --${k}: ${v};`);
css.push(`  --font-display: ${tokens.font.display};`, `  --font-ui: ${tokens.font.ui};`);
for (const [k, v] of Object.entries(tokens.radius)) css.push(`  --r-${k}: ${v}px;`);
css.push('}', '');
fs.writeFileSync(path.join(design, 'tokens.css'), '/* Written by design/reference/build.mjs from design/tokens.json. Do not edit by hand. */\n' + css.join('\n'));

const file = s => `${String(s.n).padStart(2, '0')}-${s.id}.html`;
const outDir = path.join(here, 'screens');
fs.mkdirSync(outDir, { recursive: true });

for (const s of SCREENS) {
  const html = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pentad design reference: ${String(s.n).padStart(2, '0')} ${s.name}</title>
<link rel="stylesheet" href="../../tokens.css">
<link rel="stylesheet" href="../styles.css">
</head>
<body>
<div class="frame ${s.tall ? 'tall' : 'short'}" id="s${String(s.n).padStart(2, '0')}" data-screen="${s.id}">
<main class="content">${s.body}
</main>
${nav(s.nav)}
</div>
</body>
</html>
`;
  fs.writeFileSync(path.join(outDir, file(s)), html);
}

const index = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pentad design reference: all screens</title>
<style>
  body { margin: 0; padding: 24px; background: #1b1b1b; color: #eee; font: 14px system-ui, sans-serif; }
  h1 { font-size: 18px; margin: 0 0 6px; } p { margin: 0 0 20px; color: #aaa; }
  .grid { display: flex; flex-wrap: wrap; gap: 28px; }
  figure { margin: 0; } figcaption { margin-bottom: 8px; }
  iframe { display: block; width: 390px; border: 0; border-radius: 6px; }
  .pair { display: flex; gap: 8px; } .pair img { width: 390px; border-radius: 6px; }
</style>
</head>
<body>
<h1>Pentad design reference</h1>
<p>Left: the built reference. Right: the Owner's mockup. The mockup is the source of truth.</p>
<div class="grid">
${SCREENS.map(s => `<figure><figcaption>${String(s.n).padStart(2, '0')} ${s.name}</figcaption><div class="pair"><iframe src="screens/${file(s)}" height="${s.tall ? 845 : 703}" title="${s.name}"></iframe><img src="../mockups/${file(s).replace('.html', '.png')}" alt="Mockup: ${s.name}"></div></figure>`).join('\n')}
</div>
</body>
</html>
`;
fs.writeFileSync(path.join(here, 'index.html'), index);
console.log(`built ${SCREENS.length} screens`);
