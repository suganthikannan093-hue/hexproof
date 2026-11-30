import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { runHook } from '../../src/wards/hook.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';
import type { CompiledRuleSet } from '../../src/wards/types.js';

export const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export interface HookOutcome {
  exit: 0 | 2;
  stderr: string;
  stdout: string;
  /** rule id parsed from the block line, or null */
  ruleId: string | null;
}

// ---------------------------------------------------------------- settings
export const DEFAULT_RUNS = 200;
export const DEFAULT_BIN_RUNS = 40;

/** Strict positive-integer parse. Invalid values fall back to the default with a warning. */
export function parseCount(name: string, raw: string | undefined, fallback: number, warn: (m: string) => void = console.warn): number {
  if (raw === undefined || raw === '') return fallback;
  if (!/^[1-9]\d{0,6}$/.test(raw)) {
    warn(`${name}="${raw}" is not a positive integer; using ${fallback}`);
    return fallback;
  }
  return Number(raw);
}

/** Strict 32-bit integer parse. Undefined means a random seed. */
export function parseSeed(raw: string | undefined, warn: (m: string) => void = console.warn): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (!/^-?\d{1,10}$/.test(raw) || Math.abs(Number(raw)) > 2 ** 31) {
    warn(`HEXPROOF_PBT_SEED="${raw}" is not a 32-bit integer; using a random seed`);
    return undefined;
  }
  return Number(raw);
}

export const PBT = {
  runs: parseCount('HEXPROOF_PBT_RUNS', process.env['HEXPROOF_PBT_RUNS'], DEFAULT_RUNS),
  binRuns: parseCount('HEXPROOF_PBT_BIN_RUNS', process.env['HEXPROOF_PBT_BIN_RUNS'], DEFAULT_BIN_RUNS),
  seed: parseSeed(process.env['HEXPROOF_PBT_SEED']),
};

export function params(kind: 'inproc' | 'bin', settings: { runs: number; binRuns: number; seed: number | undefined } = PBT): fc.Parameters<unknown> {
  const p: fc.Parameters<unknown> = { numRuns: kind === 'inproc' ? settings.runs : settings.binRuns };
  if (settings.seed !== undefined) p.seed = settings.seed;
  return p;
}

// ---------------------------------------------------------------- paths
const abs = (p: string): string => (isAbsolute(p) ? p : resolve(process.cwd(), p));
export const RULES_DIR = process.env['HEXPROOF_RULES_DIR'] ? abs(process.env['HEXPROOF_RULES_DIR']) : resolve(REPO_ROOT, 'wards/rules');
export const HOOK_BIN = process.env['HEXPROOF_HOOK_BIN'] ? abs(process.env['HEXPROOF_HOOK_BIN']) : resolve(REPO_ROOT, 'dist/ward-hook.mjs');
/** Directory that holds a `corpus/` folder. HEXPROOF_CORPUS_DIR selects a staged corpus. */
export const CORPUS_ROOT = process.env['HEXPROOF_CORPUS_DIR'] ? abs(process.env['HEXPROOF_CORPUS_DIR']) : REPO_ROOT;

let cachedRules: CompiledRuleSet | undefined;
export function loadRuleSet(): CompiledRuleSet {
  cachedRules ??= compileRules(loadRules(RULES_DIR));
  return cachedRules;
}

// ---------------------------------------------------------------- runners
const RULE_ID_RE = /^HEXPROOF BLOCKED \[([^\]]+)\]/;

function toBytes(payload: unknown): Uint8Array {
  return payload instanceof Uint8Array ? payload : new TextEncoder().encode(JSON.stringify(payload));
}

function outcome(exit: number, stderr: string, stdout: string): HookOutcome {
  if (exit !== 0 && exit !== 2) throw new Error(`hook exited with ${exit}; stderr=${JSON.stringify(stderr.slice(0, 200))}`);
  return { exit, stderr, stdout, ruleId: RULE_ID_RE.exec(stderr)?.[1] ?? null };
}

export interface InProcessOptions {
  stdinTimeoutMs?: number;
  /** stdin never closes (for the timeout path) */
  hang?: boolean;
  rules?: CompiledRuleSet;
  maxBytes?: number;
}

export async function runInProcess(payload: unknown, opts: InProcessOptions = {}): Promise<HookOutcome> {
  const bytes = toBytes(payload);
  const stdin: AsyncIterable<Uint8Array> = opts.hang
    ? (async function* () {
        await new Promise<void>(() => undefined);
        yield bytes;
      })()
    : (async function* () {
        yield bytes;
      })();
  const lines: string[] = [];
  const hookOpts: { timeoutMs?: number; maxBytes?: number } = {};
  if (opts.stdinTimeoutMs !== undefined) hookOpts.timeoutMs = opts.stdinTimeoutMs;
  if (opts.maxBytes !== undefined) hookOpts.maxBytes = opts.maxBytes;
  const exit = await runHook({ stdin, stderr: (s) => lines.push(s) }, opts.rules ?? loadRuleSet(), hookOpts);
  return outcome(exit, lines.join(''), '');
}

/** Spawns the bundled hook. Child env is PATH only; a 5 second timeout fails the case. */
export function runBinary(payload: unknown): Promise<HookOutcome> {
  const bytes = toBytes(payload);
  const env: Record<string, string> = {};
  const pathVar = process.env['PATH'];
  if (pathVar !== undefined) env['PATH'] = pathVar;
  return new Promise<HookOutcome>((resolveOutcome, reject) => {
    const child = spawn(process.execPath, [HOOK_BIN], { cwd: tmpdir(), env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('binary hook timed out after 5 seconds'));
    }, 5000);
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
    });
    child.stdin.on('error', () => undefined);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        resolveOutcome(outcome(code ?? -1, stderr, stdout));
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    child.stdin.end(Buffer.from(bytes));
  });
}

// ---------------------------------------------------------------- failure reports
/** Escapes everything outside printable ASCII so hidden characters stay visible in reports. */
export function escapeForReport(s: string): string {
  return s.replace(/[^\x20-\x7E\n]/gu, (ch) => `\\u{${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`);
}

export interface FailureDetails {
  numRuns: number;
  seed: number;
  counterexample: unknown;
  errorMessage?: string;
}

export function formatFailure(label: string, d: FailureDetails): string {
  const ce = d.counterexample === undefined ? '(none)' : fc.stringify(d.counterexample);
  const lines = [
    `property ${label} failed after ${d.numRuns} run(s)`,
    `seed: ${d.seed}`,
    `reproduce: HEXPROOF_PBT_SEED=${d.seed} npm run test:pbt`,
    `counterexample: ${escapeForReport(ce.length > 4000 ? `${ce.slice(0, 4000)}...` : ce)}`,
  ];
  if (d.errorMessage) lines.push(`detail: ${escapeForReport(d.errorMessage)}`);
  return lines.join('\n');
}

/** Runs a property and throws a report with the seed and the shrunk counterexample on failure. */
export async function assertProperty<T>(
  label: string,
  kind: 'inproc' | 'bin',
  property: fc.IAsyncPropertyWithHooks<T> | fc.IPropertyWithHooks<T>,
  overrides: fc.Parameters<T> = {},
): Promise<void> {
  const result = await fc.check(property, { ...(params(kind) as fc.Parameters<T>), ...overrides });
  if (!result.failed) return;
  const d: FailureDetails = { numRuns: result.numRuns, seed: result.seed, counterexample: result.counterexample };
  const message = result.errorInstance instanceof Error ? result.errorInstance.message : undefined;
  if (message !== undefined) d.errorMessage = message;
  throw new Error(formatFailure(label, d));
}

/** Throws with the blocking rule id when an outcome is not the expected exit. */
export function describeOutcome(o: HookOutcome): string {
  return `exit ${o.exit}${o.ruleId ? ` rule ${o.ruleId}` : ''}${o.stderr ? ` stderr ${JSON.stringify(o.stderr.trimEnd())}` : ''}`;
}
