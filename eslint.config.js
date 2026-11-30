import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'dashboard/**', 'arena/runs/**', 'src/mcp/generated/**', 'power/**', 'site/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly' } },
  },
  {
    // page.evaluate callbacks run in the browser
    files: ['scripts/dashboard-smoke.mjs', 'scripts/record-video-assets.mjs'],
    languageOptions: { globals: { document: 'readonly', window: 'readonly', location: 'readonly', URL: 'readonly', requestAnimationFrame: 'readonly', performance: 'readonly' } },
  },
);
