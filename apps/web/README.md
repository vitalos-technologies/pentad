# @pentad/web

The app: its shell and screens 01 to 06, 09 to 11, 13 and 15 to 19 so far. `make dev` runs it with the sample data. What it must be:

- Vite + React + TypeScript, built to static files that the Worker serves.
- Styles: port `design/reference/styles.css` and `design/tokens.css` as they are, then split by component. No utility
  framework, no component library: the reference already is the component set (`design/components.md`).
- One component per function in `design/reference/src/ui.mjs`, one route per screen in `design/screens/`.
- Data through a small client that returns the shared schemas; `DATA_SOURCE=demo` serves
  `packages/shared/fixtures/demo.json` so every screen can be held against its mockup.
- Charts: hand-drawn SVG as in `design/reference/src/charts.mjs`; the advanced chart may load a charting library, only
  on screen 10.
- PWA: manifest, icons from `design/brand/`, a service worker that caches the shell.

The measure of done for a screen: `make design-check` puts its text within 6 px of the mockup, its four states are
tested, and every tap in `design/navigation.md` works.

`src/components/screen.tsx` draws a screen in every state it can be in. `test/screens.ts` lists each screen with its sample
answer and its own states; the state tests and the pictures (`pnpm run pictures <folder> [screen number ...]`) both read it.
