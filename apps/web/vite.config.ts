import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

const here = import.meta.dirname;
const { color } = JSON.parse(fs.readFileSync(path.join(here, '../../design/tokens.json'), 'utf8')) as { color: Record<string, string> };

/** APP-001: the manifest, and a service worker that knows the names of this build's files. Colours come from the tokens. */
const pwa = (): Plugin => ({
  name: 'pentad-pwa',
  transformIndexHtml: html => html.replace('%TOKEN_TOP%', color['bar-bg']!),
  generateBundle(_, bundle) {
    const icon = (file: string, size: number, purpose: string): object => ({ src: `/icons/${file}`, sizes: `${size}x${size}`, type: 'image/png', purpose });
    this.emitFile({
      type: 'asset', fileName: 'manifest.webmanifest',
      source: JSON.stringify({
        id: '/', name: 'Pentad', short_name: 'Pentad', lang: 'en-GB', start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait',
        background_color: color.bg, theme_color: color['bar-bg'],
        icons: [icon('icon-192.png', 192, 'any'), icon('icon-512.png', 512, 'any'), icon('icon-maskable-512.png', 512, 'maskable')],
      }),
    });
    // The sample's news pictures, from the design. No real name's picture is ever one of these.
    const pictures = path.join(here, '../../design/reference/img');
    for (const f of fs.readdirSync(pictures)) this.emitFile({ type: 'asset', fileName: `sample/${f}`, source: fs.readFileSync(path.join(pictures, f)) });
    const files = ['/', ...Object.keys(bundle).filter(f => f.startsWith('assets/')).sort().map(f => `/${f}`), '/icons/icon-192.png'];
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: fs.readFileSync(path.join(here, 'src/sw.js'), 'utf8').replace("['FILES']", JSON.stringify(files)) });
  },
});

export default defineConfig({
  plugins: [react(), pwa()],
  // Nothing is inlined into the page: the Content Security Policy allows files from this site only (SEC-007).
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: { proxy: { '/api': { target: 'http://localhost:8787', headers: { origin: 'http://localhost:8787' } } }, fs: { allow: ['../..'] } },
  test: { environment: 'jsdom', include: ['test/**/*.test.{ts,tsx}'], setupFiles: ['test/setup.ts'], sequence: { shuffle: true } },
});
