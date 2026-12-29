import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

const code = ['packages/*/{src,schemas,test}/**/*.ts', 'packages/shared/*.ts', 'services/worker/{src,test}/**/*.ts', 'apps/web/{src,test}/**/*.{ts,tsx}', '{apps,services}/*/*.config.ts'];

export default defineConfig(
  globalIgnores(['**/dist/', '**/.wrangler/', '**/coverage/', 'design/', 'docs/', '.pulse/']),
  js.configs.recommended,
  { languageOptions: { globals: Object.fromEntries(['process', 'console', 'fetch', 'AbortSignal', 'URL', 'URLSearchParams', 'Response', 'Request', 'Headers', 'setTimeout', 'document', 'window', 'self', 'caches', 'NodeFilter', 'navigator', 'Image', 'innerWidth'].map(g => [g, 'readonly'])) } },
  { files: code, extends: [ts.configs.strictTypeChecked], languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } }, rules: {
    '@typescript-eslint/no-non-null-assertion': 'off', // the code says why at the few places that need one, and tests lean on it
    '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true, }],
    '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true, ignoreVoidOperator: true }],
  } },
  // One door to the Worker's logs, which cannot print more than it should (OPS-003).
  { files: ['services/worker/src/**/*.ts'], ignores: ['services/worker/src/log.ts'], rules: { 'no-console': 'error' } },
  { files: ['**/test/**'], rules: { '@typescript-eslint/no-floating-promises': 'off', '@typescript-eslint/require-await': 'off', '@typescript-eslint/unbound-method': 'off', '@typescript-eslint/no-unnecessary-condition': 'off', '@typescript-eslint/only-throw-error': 'off',
    // A test may read config/*.json as it is: a wrong name comes back undefined and fails the assertion.
    '@typescript-eslint/no-unsafe-assignment': 'off', '@typescript-eslint/no-unsafe-member-access': 'off', '@typescript-eslint/no-unsafe-argument': 'off', '@typescript-eslint/no-unsafe-return': 'off' } },
  { files: ['apps/web/src/**/*.tsx'], plugins: { 'react-hooks': hooks }, rules: hooks.configs.recommended.rules },
);
