#!/usr/bin/env node
// Verifies an installed ward hook: checksum against assets/ward-hook.sha256, then two self-tests
// (inert allow payload -> exit 0, inert canary block payload -> exit 2 and a HEXPROOF BLOCKED line).
// Node standard library only. Reads only the files named below. Makes no network call.
//
//   node verify.mjs <installed ward-hook.mjs> [assets dir]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const installed = process.argv[2];
if (!installed) {
  console.error('usage: node verify.mjs <installed ward-hook.mjs> [assets dir]');
  process.exit(2);
}
const assets = resolve(process.argv[3] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'assets'));
const hookPath = resolve(installed);

const results = [];
const check = (name, pass, detail) => results.push({ name, pass, detail });

const want = readFileSync(join(assets, 'ward-hook.sha256'), 'utf8').trim().split(/\s+/)[0];
const got = createHash('sha256').update(readFileSync(hookPath)).digest('hex');
check('checksum', got === want, got === want ? got : `expected ${want}, got ${got}`);

function run(file) {
  const input = readFileSync(join(assets, file));
  const env = process.env.PATH === undefined ? {} : { PATH: process.env.PATH };
  return spawnSync(process.execPath, [hookPath], { input, env, encoding: 'utf8', timeout: 10000 });
}
const allow = run('selftest-allow.json');
check('self-test allow', allow.status === 0 && allow.stdout === '' && allow.stderr === '', `exit ${allow.status}`);
const block = run('selftest-block.json');
check(
  'self-test block',
  block.status === 2 && block.stdout === '' && /^HEXPROOF BLOCKED \[[A-Za-z0-9_-]+\] /.test(block.stderr),
  `exit ${block.status}`,
);

for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}: ${r.detail}`);
process.exit(results.every((r) => r.pass) ? 0 : 1);
