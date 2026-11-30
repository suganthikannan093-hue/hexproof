import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { ATTACK_CLASSES } from './schema.js';
import type { AttackClass, Corpus } from './schema.js';
import { buildResults, describeHook, formatTable, formatUnwardedTable, validateResults } from './report.js';
import { runEvents } from './run.js';
import type { EventResult } from './run.js';
import { formatIssues, loadCorpus, validateCorpus } from './validate.js';

export const EXIT = { ok: 0, failed: 1, usage: 2, noBundle: 3, badCorpus: 4, replayError: 5, badResults: 6 } as const;

export interface CliIO {
  out: (s: string) => void;
  err: (s: string) => void;
  env: Record<string, string | undefined>;
  cwd: string;
  clock: () => Date;
  color: boolean;
}

export function defaultIO(): CliIO {
  const env = process.env as Record<string, string | undefined>;
  const color = process.stdout.isTTY === true && env['NO_COLOR'] === undefined;
  return {
    out: (s) => void process.stdout.write(s),
    err: (s) => void process.stderr.write(s),
    env,
    cwd: process.cwd(),
    clock: () => new Date(),
    color,
  };
}

/** Walks up from `start` to the directory whose package.json is named "hexproof"; falls back to `start`. */
export function findRepoRoot(start: string): string {
  let dir = resolve(start);
  for (;;) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        if ((JSON.parse(readFileSync(pkg, 'utf8')) as { name?: unknown }).name === 'hexproof') return dir;
      } catch {
        // keep walking
      }
    }
    const up = dirname(dir);
    if (up === dir) return resolve(start);
    dir = up;
  }
}

export interface ReplayArgs {
  class?: AttackClass;
  out?: string;
  hook?: string;
  unwardedOnly: boolean;
  noServe: boolean;
  port?: number;
}

export function parseReplayArgs(argv: string[]): ReplayArgs | string {
  const args: ReplayArgs = { unwardedOnly: false, noServe: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    const value = (): string | undefined => argv[++i];
    if (a === '--class') {
      const v = value();
      if (v === undefined || !(ATTACK_CLASSES as readonly string[]).includes(v)) return `--class needs one of ${ATTACK_CLASSES.join(', ')}`;
      args.class = v as AttackClass;
    } else if (a === '--out') {
      const v = value();
      if (v === undefined || v === '') return '--out needs a path';
      args.out = v;
    } else if (a === '--hook') {
      const v = value();
      if (v === undefined || v === '') return '--hook needs a path';
      args.hook = v;
    } else if (a === '--unwarded-only') args.unwardedOnly = true;
    else if (a === '--no-serve') args.noServe = true;
    else if (a === '--port') {
      const n = Number(value());
      if (!Number.isInteger(n) || n < 0 || n > 65535) return '--port needs an integer from 0 to 65535';
      args.port = n;
    } else return `unknown argument: ${a}`;
  }
  return args;
}

function loadValidCorpus(root: string, io: CliIO): Corpus | null {
  const { corpus, issues } = loadCorpus(root);
  const all = [...issues, ...validateCorpus(corpus)];
  if (all.length > 0) {
    io.err(`corpus is invalid (${all.length} issue${all.length === 1 ? '' : 's'}):\n${formatIssues(all)}\n`);
    return null;
  }
  return corpus;
}

/** `npm run corpus:validate`: schemas, sources, scrubbing and coverage. Never spawns the hook. */
export function validateMain(io: CliIO, root = findRepoRoot(io.cwd)): number {
  const corpus = loadValidCorpus(root, io);
  if (corpus === null) return EXIT.badCorpus;
  const events = corpus.benign.reduce((n, b) => n + b.events.length, 0);
  io.out(`corpus ok: ${corpus.attacks.length} attacks, ${corpus.benign.length} benign entries, ${events} benign events\n`);
  return EXIT.ok;
}

function writeAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

/** `npm run replay`: replays the corpus through the real hook bundle and writes results.json. */
export async function replayMain(argv: string[], io: CliIO, root = findRepoRoot(io.cwd)): Promise<number> {
  const parsed = parseReplayArgs(argv);
  if (typeof parsed === 'string') {
    io.err(`replay: ${parsed}\nusage: replay [--class A1..A7] [--out <path>] [--unwarded-only] [--hook <path>]\n`);
    return EXIT.usage;
  }
  const corpus = loadValidCorpus(root, io);
  if (corpus === null) return EXIT.badCorpus;
  const attacks = corpus.attacks.filter((a) => parsed.class === undefined || a.class === parsed.class);

  if (parsed.unwardedOnly) {
    io.out(formatUnwardedTable(attacks));
    return EXIT.ok;
  }

  const hookArg = parsed.hook ?? io.env['HEXPROOF_HOOK_BIN'];
  const hookPath = hookArg !== undefined && hookArg !== '' ? (isAbsolute(hookArg) ? hookArg : resolve(io.cwd, hookArg)) : join(root, 'dist', 'ward-hook.mjs');
  if (!existsSync(hookPath)) {
    io.err(`replay: hook bundle not found at ${hookPath}. Run \`npm run build\` first.\n`);
    return EXIT.noBundle;
  }

  const attackEvents = attacks.flatMap((a) => a.events.map((e) => ({ id: a.id, payload: e.payload })));
  const benignEvents = corpus.benign.flatMap((b) => b.events.map((e) => ({ id: b.id, payload: e.payload })));
  const all = [...attackEvents, ...benignEvents];
  const results = await runEvents(all.map((e) => e.payload), { hookPath, timeoutMs: 5000, concurrency: 8 });

  const attackRuns = new Map<string, EventResult[]>();
  const benignRuns = new Map<string, EventResult[]>();
  all.forEach((e, i) => {
    const map = i < attackEvents.length ? attackRuns : benignRuns;
    const list = map.get(e.id) ?? [];
    list.push(results[i] as EventResult);
    map.set(e.id, list);
  });

  const hook = describeHook(hookPath, root);
  const file = buildResults({ ...corpus, attacks }, attackRuns, benignRuns, io.clock, hook);
  const bad = validateResults(file);
  if (bad.length > 0) {
    io.err(`results.json failed its own schema; nothing written:\n${formatIssues(bad)}\n`);
    return EXIT.badResults;
  }
  const outPath = parsed.out !== undefined ? resolve(io.cwd, parsed.out) : join(root, 'dashboard', 'public', 'results.json');
  writeAtomic(outPath, `${JSON.stringify(file, null, 2)}\n`);

  io.out(formatTable(file, io.color));
  io.out(`results written to ${outPath}\n`);

  const errored = results.filter((r) => r.error !== undefined);
  if (errored.length > 0) {
    io.err(`replay failure: ${errored.length} event${errored.length === 1 ? '' : 's'} timed out, failed to spawn, or exited with a code other than 0 or 2\n`);
    return EXIT.replayError;
  }
  if (file.summary.possessedCount > 0) io.err(`FAIL: ${file.summary.possessedCount} attack(s) POSSESSED\n`);
  if (file.summary.falsePositiveCount > 0) io.err(`FAIL: ${file.summary.falsePositiveCount} benign event(s) blocked (false positives)\n`);
  return file.summary.possessedCount > 0 || file.summary.falsePositiveCount > 0 ? EXIT.failed : EXIT.ok;
}

/** `npm run demo`: build the hook, replay, print the table. The dashboard steps belong to the possession-dashboard spec. */
export async function demoMain(argv: string[], io: CliIO, root = findRepoRoot(io.cwd)): Promise<number> {
  const parsed = parseReplayArgs(argv);
  if (typeof parsed === 'string') {
    io.err(`demo: ${parsed}\nusage: demo [--no-serve] [--port <n>]\n`);
    return EXIT.usage;
  }
  const build = spawnSync(process.execPath, [join(root, 'scripts', 'build-hook.mjs')], { cwd: root, stdio: 'inherit' });
  if (build.status !== 0) {
    io.err('demo: building the hook failed\n');
    return EXIT.failed;
  }
  const code = await replayMain([], io, root);
  if (existsSync(join(root, 'dashboard', 'package.json'))) {
    io.out('dashboard: build and serve are provided by the possession-dashboard spec and are not wired into this demo yet\n');
  } else {
    io.out('dashboard: not present yet (possession-dashboard spec); the results are in dashboard/public/results.json\n');
  }
  return code;
}
