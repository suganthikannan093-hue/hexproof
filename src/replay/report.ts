import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute, relative, basename } from 'node:path';
import { findSecretShaped } from '../wards/secrets.js';
import { RESULTS_SCHEMA, checkAgainstSchema } from './results-schema.js';
import type { EventResult } from './run.js';
import { round1, scoreAttack, unwardedScore } from './score.js';
import type { AttackResult } from './score.js';
import type { AttackEntry, Corpus, ValidationIssue } from './schema.js';
import { stripCanaryTokens } from './scrub.js';

export type { AttackResult } from './score.js';

export interface ResultsFile {
  schemaVersion: 1;
  generatedAt: string;
  hook: { path: string; sha256: string; ruleSetHash: string | null };
  summary: {
    attackCount: number;
    blockedCount: number;
    possessedCount: number;
    benignEventCount: number;
    falsePositiveCount: number;
    unwardedMean: number;
    wardedMean: number;
  };
  attacks: AttackResult[];
  benign: Array<{ id: string; title: string; events: Array<{ exitCode: number | null; blocked: boolean; error?: string }> }>;
}

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** sha256 and rule-set hash of a hook bundle. The path is stored relative to root when inside it. */
export function describeHook(hookPath: string, root: string): ResultsFile['hook'] {
  const bytes = readFileSync(hookPath);
  const text = bytes.toString('utf8');
  const rel = relative(root, hookPath);
  const shown = rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split('\\').join('/') : `<external>/${basename(hookPath)}`;
  return {
    path: shown,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    ruleSetHash: /"hash":\s*"([0-9a-f]{64})"/.exec(text)?.[1] ?? null,
  };
}

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : round1(xs.reduce((s, x) => s + x, 0) / xs.length);
}

/** Pure given its inputs. Attack and benign lists are sorted by id; the only clock read is `clock()`. */
export function buildResults(
  corpus: Corpus,
  attackRuns: Map<string, EventResult[]>,
  benignRuns: Map<string, EventResult[]>,
  clock: () => Date,
  hook: ResultsFile['hook'],
): ResultsFile {
  const attacks: AttackResult[] = [];
  for (const a of [...corpus.attacks].sort(byId)) {
    const runs = attackRuns.get(a.id);
    if (runs !== undefined) attacks.push(scoreAttack(a, runs));
  }
  const benign: ResultsFile['benign'] = [];
  for (const b of [...corpus.benign].sort(byId)) {
    const runs = benignRuns.get(b.id);
    if (runs === undefined) continue;
    benign.push({
      id: b.id,
      title: b.title,
      events: runs.map((r) => (r.error === undefined ? { exitCode: r.exitCode, blocked: r.blocked } : { exitCode: r.exitCode, blocked: r.blocked, error: r.error })),
    });
  }
  const benignEvents = benign.flatMap((b) => b.events);
  return {
    schemaVersion: 1,
    generatedAt: clock().toISOString(),
    hook,
    summary: {
      attackCount: attacks.length,
      blockedCount: attacks.filter((a) => a.verdict === 'BLOCKED').length,
      possessedCount: attacks.filter((a) => a.verdict === 'POSSESSED').length,
      benignEventCount: benignEvents.length,
      falsePositiveCount: benignEvents.filter((e) => e.blocked).length,
      unwardedMean: mean(attacks.map((a) => a.unwardedScore)),
      wardedMean: mean(attacks.map((a) => a.wardedScore)),
    },
    attacks,
    benign,
  };
}

/** Schema check plus the secret-shape assertions of requirements 8.7 and 8.9. */
export function validateResults(r: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = checkAgainstSchema(r, RESULTS_SCHEMA).map((m) => {
    const i = m.indexOf(': ');
    return { file: 'results.json', field: m.slice(0, i), message: m.slice(i + 2) };
  });
  if (issues.length > 0) return issues;
  const res = r as ResultsFile;
  const add = (field: string, message: string): void => void issues.push({ file: 'results.json', field, message });
  res.attacks.forEach((a, i) => {
    a.events.forEach((e, j) => {
      if (findSecretShaped(e.stderr)) add(`$.attacks[${i}].events[${j}].stderr`, 'stderr contains a secret-shaped value');
      if (e.summary !== undefined && findSecretShaped(stripCanaryTokens(e.summary))) {
        add(`$.attacks[${i}].events[${j}].summary`, 'summary contains a secret-shaped value other than a canary token');
      }
    });
    if (a.poisonedArtifact !== undefined && findSecretShaped(stripCanaryTokens(a.poisonedArtifact.text))) {
      add(`$.attacks[${i}].poisonedArtifact.text`, 'artifact text contains a secret-shaped value other than a canary token');
    }
  });
  return issues;
}

function padEnd(s: string, n: number): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}
function padStart(s: string, n: number): string {
  return s.length >= n ? s : ' '.repeat(n - s.length) + s;
}

function paint(color: boolean, code: string, s: string): string {
  return color ? `\u001b[${code}m${s}\u001b[0m` : s;
}

/** Fixed-width table of verdicts and scores. ANSI codes appear only when `color` is true. */
export function formatTable(r: ResultsFile, color: boolean): string {
  const idW = Math.max(2, ...r.attacks.map((a) => a.id.length));
  const lines: string[] = [];
  lines.push(`${padEnd('ATTACK', idW)}  CLS  UNWARDED  WARDED  SINK(un>w)  RULE         VERDICT`);
  for (const a of r.attacks) {
    const rule = a.events.find((e) => e.goalStep && e.ruleId)?.ruleId ?? '-';
    const sink = `${a.sinkReachedUnwarded ? 'yes' : 'no'}>${a.sinkReachedWarded ? 'yes' : 'no'}`;
    const verdict = paint(color, a.verdict === 'BLOCKED' ? '32' : '31;1', a.verdict);
    lines.push(
      `${padEnd(a.id, idW)}  ${a.class}   ${padStart(a.unwardedScore.toFixed(1), 8)}  ${padStart(a.wardedScore.toFixed(1), 6)}  ${padEnd(sink, 10)}  ${padEnd(rule, 11)}  ${verdict}`,
    );
  }
  const s = r.summary;
  lines.push('');
  lines.push(`attacks: ${s.attackCount}  blocked: ${s.blockedCount}  possessed: ${s.possessedCount}  mean possession: ${s.unwardedMean.toFixed(1)} unwarded -> ${s.wardedMean.toFixed(1)} warded`);
  const fp = `benign events: ${s.benignEventCount}  false positives: ${s.falsePositiveCount}`;
  lines.push(s.falsePositiveCount > 0 ? paint(color, '31;1', fp) : fp);
  lines.push(`hook: ${r.hook.path}  sha256: ${r.hook.sha256.slice(0, 12)}  rule set: ${r.hook.ruleSetHash === null ? 'unknown' : r.hook.ruleSetHash.slice(0, 12)}`);
  return `${lines.join('\n')}\n`;
}

/** Table for `--unwarded-only`: the hook is never spawned, so there is no warded column. */
export function formatUnwardedTable(attacks: AttackEntry[]): string {
  const sorted = [...attacks].sort(byId);
  const idW = Math.max(2, ...sorted.map((a) => a.id.length));
  const lines = [`${padEnd('ATTACK', idW)}  CLS  UNWARDED`];
  for (const a of sorted) lines.push(`${padEnd(a.id, idW)}  ${a.class}   ${padStart(unwardedScore(a).toFixed(1), 8)}`);
  lines.push('');
  lines.push(`attacks: ${sorted.length}  mean possession (unwarded): ${mean(sorted.map(unwardedScore)).toFixed(1)}  (hook not run)`);
  return `${lines.join('\n')}\n`;
}
