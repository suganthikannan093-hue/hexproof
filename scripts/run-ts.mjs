#!/usr/bin/env node
// Bundles a TypeScript entry point (bin/*.ts) in memory with esbuild and runs it.
// Writes no files. Usage: node scripts/run-ts.mjs bin/replay.ts [args...]
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entry = process.argv[2];
if (!entry) {
  console.error('usage: run-ts.mjs <entry.ts> [args...]');
  process.exit(2);
}
const res = await build({
  entryPoints: [resolve(process.cwd(), entry)],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  logLevel: 'silent',
  absWorkingDir: root,
});
const text = res.outputFiles[0].text;
process.argv.splice(1, 2, entry);
await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
