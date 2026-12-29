/** Vite's, which the tests are built with: the files a pattern names, read when the test is built. */
interface ImportMeta { glob<T>(pattern: string, options: { query: '?raw'; import: 'default'; eager: true }): Record<string, T> }
