import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ForgeEnv } from './types.js';
import type { StageDir } from './stage.js';

export interface PropertyFailure {
  property: string;
  seed: number | null;
  counterexample: string;
}

export interface PropertyOutcome {
  pass: boolean;
  failures: PropertyFailure[];
  /** set when the suite could not be run or timed out: the gate fails closed */
  error?: string;
}

export const PROPERTY_TIMEOUT_MS = 10 * 60 * 1000;
/** Files of the property suite P1 to P6, the meta checks, and the harness checks (not the forge's own tests). */
export const PROPERTY_FILTERS = ['tests/property/p1-', 'tests/property/p2-', 'tests/property/p3-', 'tests/property/p4-', 'tests/property/p5-', 'tests/property/p6-', 'tests/property/meta', 'tests/property/harness', 'tests/property/arbitraries.test'];

interface JsonAssertion {
  fullName?: string;
  status?: string;
  failureMessages?: string[];
}

/** Pure parser for the vitest JSON reporter output. */
export function parseVitestJson(text: string): PropertyOutcome {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { pass: false, failures: [], error: 'property suite output is not valid JSON' };
  }
  const d = data as { numTotalTests?: number; testResults?: Array<{ assertionResults?: JsonAssertion[]; status?: string; message?: string }> };
  const results = Array.isArray(d.testResults) ? d.testResults : [];
  const failures: PropertyFailure[] = [];
  let total = 0;
  for (const file of results) {
    if (file.status === 'failed' && (file.assertionResults?.length ?? 0) === 0) {
      failures.push({ property: '(suite)', seed: null, counterexample: String(file.message ?? 'suite failed to run').slice(0, 300) });
    }
    for (const a of file.assertionResults ?? []) {
      total++;
      if (a.status !== 'failed') continue;
      const msg = (a.failureMessages ?? []).join('\n');
      const seed = /seed: (-?\d+)/.exec(msg)?.[1];
      const ce = /counterexample: ([^\n]*)/.exec(msg)?.[1] ?? msg.split('\n')[0] ?? '';
      failures.push({ property: a.fullName ?? '(unnamed)', seed: seed === undefined ? null : Number(seed), counterexample: ce.slice(0, 300) });
    }
  }
  if (total === 0 && failures.length === 0) return { pass: false, failures, error: 'property suite ran no tests' };
  return { pass: failures.length === 0, failures };
}

export interface PropertyRunOptions {
  timeoutMs?: number;
  runs?: number;
  binRuns?: number;
  seed?: number;
}

/**
 * Runs the real property suite (vitest in toolRoot) against the staged rules, corpus, and bundle.
 * Fails closed: any runner problem or the 10 minute timeout is reported as `error`.
 */
export function runPropertySuite(env: ForgeEnv, stage: StageDir, opts: PropertyRunOptions = {}): Promise<PropertyOutcome> {
  const vitest = join(env.toolRoot, 'node_modules', 'vitest', 'vitest.mjs');
  if (!existsSync(vitest)) return Promise.resolve({ pass: false, failures: [], error: 'vitest is not installed' });
  const out = join(stage.path, 'pbt.json');
  const childEnv: Record<string, string> = {
    HEXPROOF_RULES_DIR: stage.rulesDir,
    HEXPROOF_HOOK_BIN: stage.bundlePath,
    HEXPROOF_CORPUS_DIR: stage.corpusRoot,
  };
  const pathVar = process.env['PATH'];
  if (pathVar !== undefined) childEnv['PATH'] = pathVar;
  if (opts.runs !== undefined) childEnv['HEXPROOF_PBT_RUNS'] = String(opts.runs);
  if (opts.binRuns !== undefined) childEnv['HEXPROOF_PBT_BIN_RUNS'] = String(opts.binRuns);
  if (opts.seed !== undefined) childEnv['HEXPROOF_PBT_SEED'] = String(opts.seed);

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [vitest, 'run', ...PROPERTY_FILTERS, '--reporter=json', `--outputFile=${out}`], { cwd: env.toolRoot, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < 4000) stderr += d.toString('utf8');
    });
    child.stdout.on('data', () => undefined);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, opts.timeoutMs ?? PROPERTY_TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ pass: false, failures: [], error: `cannot start the property suite: ${e.message}` });
    });
    child.on('close', () => {
      clearTimeout(timer);
      if (timedOut) return resolve({ pass: false, failures: [], error: 'property suite timed out' });
      if (!existsSync(out)) return resolve({ pass: false, failures: [], error: `property suite produced no report: ${stderr.trim().slice(-200)}` });
      resolve(parseVitestJson(readFileSync(out, 'utf8')));
    });
  });
}
