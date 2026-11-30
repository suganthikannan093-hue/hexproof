#!/usr/bin/env node
// Writes dashboard/src/results.schema.json from the TypeScript schema in src/replay/results-schema.ts.
// Writes only to that file.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'dashboard/src/results.schema.json');

const res = await build({
  entryPoints: [resolve(root, 'src/replay/results-schema.ts')],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  logLevel: 'silent',
});
const { RESULTS_SCHEMA } = await import(`data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text).toString('base64')}`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(RESULTS_SCHEMA, null, 2)}\n`);
console.log(`built ${out}`);
