#!/usr/bin/env node
// secret-guard: development PreToolUse hook for read tools (see .kiro/hooks/secret-guard.json).
//
// Blocks (exit 2, reason on stderr) any read-tool input that names:
//   - a .env* file (any directory),
//   - the user's home-level ~/.kiro directory,
//   - the user's home-level ~/.aws directory.
// Workspace-relative `.kiro/...` paths stay allowed.
//
// It only inspects strings in the tool input. It never opens, reads, or prints any file
// it is asked about. Node standard library only. Not part of the ward engine, so it may
// read process.env (HOME) and is not subject to the engine's determinism rule.
//
// Exit codes: 0 allow, 2 block. Unparseable input blocks (fail closed). Valid JSON with no
// tool input has nothing to judge and is allowed.

import { homedir } from 'node:os';
import path from 'node:path';

const MAX_STDIN = 1024 * 1024;
const STDIN_TIMEOUT_MS = 3000;
// Keys that hold search text or prose, not file paths.
const TEXT_KEYS = new Set(['query', 'explanation', 'searchPhrase', 'pattern', 'symbol_name', 'description']);

export function readStdin(stream, timeoutMs = STDIN_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(Buffer.concat(chunks).toString('utf8')), timeoutMs);
    stream.on('data', (c) => {
      size += c.length;
      if (size > MAX_STDIN) return finish(null);
      chunks.push(c);
    });
    stream.on('end', () => finish(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', () => finish(null));
  });
}

/** Collect [key, string] pairs from any JSON value, bounded in depth and count. */
export function collectStrings(value, key = '', out = [], depth = 0) {
  if (out.length > 2000 || depth > 8) return out;
  if (typeof value === 'string') {
    out.push([key, value]);
  } else if (Array.isArray(value)) {
    for (const v of value) collectStrings(v, key, out, depth + 1);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) collectStrings(v, k, out, depth + 1);
  }
  return out;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Returns a reason code for a protected path string, or null. Pure apart from homedir(). */
export function classify(raw, home = homedir()) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096) return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f]/g, '').replace(/\\/g, '/').trim();
  const norm = path.posix.normalize(cleaned);

  // .env*: the last path component starts with ".env" (".env", ".env.local", ".env*").
  const last = norm.split('/').filter(Boolean).pop() ?? '';
  if (/^\.env/i.test(last)) return 'env-file';

  // Home-level directories. Home spellings: ~, $HOME, ${HOME}, %USERPROFILE%, the real home
  // directory, and /home/<user>, /Users/<user>, /root, C:/Users/<user>.
  const homeNorm = home ? home.replace(/\\/g, '/').replace(/\/+$/, '') : '';
  const prefixes = [
    '~',
    '$HOME',
    '${HOME}',
    '%USERPROFILE%',
    '/root',
    '[A-Za-z]:/Users/[^/]+',
    '/home/[^/]+',
    '/Users/[^/]+',
  ];
  if (homeNorm) prefixes.push(escapeRe(homeNorm));
  const homeRe = (dir) =>
    new RegExp(`^(?:${prefixes.map((p, i) => (i < 4 ? escapeRe(p) : p)).join('|')})/${escapeRe(dir)}(?:/|$)`, 'i');
  if (homeRe('.kiro').test(norm)) return 'home-kiro';
  if (homeRe('.aws').test(norm)) return 'home-aws';
  return null;
}

export function judge(payload, home = homedir()) {
  const input = payload && typeof payload === 'object' ? (payload.tool_input ?? payload.toolArgs ?? null) : null;
  if (input === null || typeof input !== 'object') return null;
  for (const [key, text] of collectStrings(input)) {
    if (TEXT_KEYS.has(key)) continue;
    const reason = classify(text, home);
    if (reason) return { reason, sample: text };
  }
  return null;
}

async function main() {
  const text = await readStdin(process.stdin);
  if (text === null || text.trim() === '') {
    process.stderr.write('secret-guard BLOCKED: empty or oversize hook input\n');
    return 2;
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    process.stderr.write('secret-guard BLOCKED: hook input is not valid JSON\n');
    return 2;
  }
  const verdict = judge(payload);
  if (!verdict) return 0;
  // eslint-disable-next-line no-control-regex
  const shown = verdict.sample.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 120);
  process.stderr.write(`secret-guard BLOCKED (${verdict.reason}): reading ${shown} is not allowed in this repo\n`);
  return 2;
}

// Run only when executed directly, so the helpers stay importable.
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('secret-guard.mjs')) {
  main().then(
    (code) => process.exit(code),
    () => {
      process.stderr.write('secret-guard BLOCKED: internal error\n');
      process.exit(2);
    },
  );
}
