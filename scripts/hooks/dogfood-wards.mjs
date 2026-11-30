#!/usr/bin/env node
// dogfood-wards: development PreToolUse hook (see .kiro/hooks/dogfood-wards.json).
//
// Runs this repository's own ward hook (dist/ward-hook.mjs) on the build session's tool calls,
// with one scoped allowance so the repo can write its own attack corpus and payload fixtures:
//
//   A call is passed WITHOUT going through the wards only when ALL of these hold:
//     1. the tool is a plain file-write tool (fs_write, fs_append, str_replace, write),
//     2. it names at least one path, and EVERY path resolves (after "..", symlinks, and the
//        payload cwd) to a file under <repo>/corpus/ or <repo>/tests/fixtures/,
//     3. no path contains a control or hidden character or a backslash.
//   Everything else, including every shell, web, and MCP call and every write anywhere else
//   (src/, wards/, .kiro/, .vscode/, power/, ...), is piped unchanged to dist/ward-hook.mjs and
//   its exit code and stderr line are relayed.
//
// The rules are not touched: this is an allow-scope in front of the hook, not a rule change.
// The corpus holds inert attack text on purpose, and the benign and attack replays still run the
// real hook over it. A shell command that writes into corpus/ (for example `cat > corpus/x`) is
// still judged by the wards, so write corpus files with the write tools.
//
// Exit codes: the relayed 0 or 2. Any other child exit code, unreadable or oversize input, or a
// spawn failure exits 2 (fail closed). If dist/ward-hook.mjs does not exist yet (it is a build
// output) the script exits 1 with a message: Kiro treats that as a warning and runs the tool, so
// a fresh clone can still run `npm run build`. Node standard library only. Not part of the ward
// engine, so it may read the file system and is not subject to the engine's determinism rule.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_STDIN = 4 * 1024 * 1024;
const STDIN_TIMEOUT_MS = 5000;
const WRITE_TOOLS = new Set(['fs_write', 'fs_append', 'str_replace', 'write']);
const PATH_KEYS = new Set(['path', 'file_path', 'filepath', 'target']);
const SCOPE_DIRS = ['corpus', 'tests/fixtures'];
// eslint-disable-next-line no-control-regex
const UNSAFE_PATH = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\\]|[\u{E0000}-\u{E007F}]/u;

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, '..', '..');

function readStdin(stream, timeoutMs = STDIN_TIMEOUT_MS) {
  return new Promise((resolveRead) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolveRead(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    stream.on('data', (c) => {
      size += c.length;
      if (size > MAX_STDIN) return finish(null);
      chunks.push(c);
    });
    stream.on('end', () => finish(Buffer.concat(chunks)));
    stream.on('error', () => finish(null));
  });
}

/**
 * Real path of the deepest existing ancestor, plus the not-yet-existing remainder.
 * Returns null for a dangling symlink, because a write would follow it to an unknown place.
 */
function realish(p) {
  let cur = p;
  const rest = [];
  for (;;) {
    try {
      return resolve(realpathSync(cur), ...rest.reverse());
    } catch {
      try {
        lstatSync(cur);
        return null; // exists but cannot be resolved: a dangling symlink
      } catch {
        // really absent: look at the parent
      }
      const up = dirname(cur);
      if (up === cur) return p;
      rest.push(basename(cur));
      cur = up;
    }
  }
}

function collectPaths(value, key, out, depth) {
  if (depth > 6 || out.length > 100) return;
  if (typeof value === 'string') {
    if (PATH_KEYS.has(key)) out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) collectPaths(v, key === 'paths' ? 'path' : key, out, depth + 1);
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) collectPaths(v, k.toLowerCase(), out, depth + 1);
  }
}

/** True when the payload is a plain write whose every path stays inside the allow-scope. */
export function inAllowScope(payload, root = REPO_ROOT) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const name = payload.tool_name ?? payload.toolName;
  if (typeof name !== 'string' || !WRITE_TOOLS.has(name)) return false;
  const input = payload.tool_input ?? payload.toolInput ?? payload.toolArgs;
  if (input === null || typeof input !== 'object') return false;
  const paths = [];
  collectPaths(input, '', paths, 0);
  if (paths.length === 0) return false;

  const cwd = typeof payload.cwd === 'string' && isAbsolute(payload.cwd) ? payload.cwd : root;
  const realRoot = realish(root);
  for (const p of paths) {
    if (p === '' || p.length > 4096 || UNSAFE_PATH.test(p)) return false;
    const abs = realish(resolve(cwd, p));
    if (abs === null) return false;
    const rel = relative(realRoot, abs).split(sep).join('/');
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return false;
    if (!SCOPE_DIRS.some((d) => rel.startsWith(`${d}/`))) return false;
  }
  return true;
}

async function main() {
  const input = await readStdin(process.stdin);
  if (input === null) {
    process.stderr.write('HEXPROOF BLOCKED [HXP-INTERNAL] dogfood hook could not read the event\n');
    process.exit(2);
  }
  let payload = null;
  try {
    payload = JSON.parse(input.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    // not JSON: the ward hook blocks it
  }
  if (inAllowScope(payload)) process.exit(0);

  const hook = resolve(REPO_ROOT, 'dist', 'ward-hook.mjs');
  if (!existsSync(hook)) {
    process.stderr.write('dogfood-wards: dist/ward-hook.mjs is missing; run `npm run build`. The call was not checked.\n');
    process.exit(1);
  }
  const env = process.env.PATH === undefined ? {} : { PATH: process.env.PATH };
  const r = spawnSync(process.execPath, [hook], { input, env, encoding: 'utf8', timeout: 15000 });
  if (r.status === 0 || r.status === 2) {
    if (r.stderr) process.stderr.write(r.stderr);
    process.exit(r.status);
  }
  process.stderr.write('HEXPROOF BLOCKED [HXP-INTERNAL] dogfood hook: the ward hook did not return 0 or 2\n');
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
