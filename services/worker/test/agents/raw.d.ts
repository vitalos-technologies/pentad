declare module '*?raw' {
  const text: string;
  export default text;
}

interface ImportMeta {
  /** Vite's own: every matching file, read when the test is built. */
  glob(pattern: string, options: { query: '?raw'; import: 'default'; eager: true }): Record<string, unknown>;
}
