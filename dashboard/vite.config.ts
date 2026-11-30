import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  // HEXPROOF_SITE_BASE=/hexproof/ is set by `npm run build:site` for GitHub Pages.
  base: process.env['HEXPROOF_SITE_BASE'] ?? './',
  publicDir: resolve(root, 'public'),
  build: { outDir: resolve(root, 'dist'), emptyOutDir: true, modulePreload: { polyfill: false }, sourcemap: false, target: 'es2022' },
});
