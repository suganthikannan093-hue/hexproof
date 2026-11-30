import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PossessionRecord } from '../../src/forge/types.js';
import type { AttackEntry, Corpus } from '../../src/replay/schema.js';
import type { EventResult } from '../../src/replay/run.js';
import { loadCorpus } from '../../src/replay/validate.js';
import { loadRules } from '../../src/wards/loader.js';
import type { WardRule } from '../../src/wards/types.js';

export const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const HELD_OUT_ID = 'A4-900-heldout-irm-canary-post';

const made: string[] = [];

/** Temp root with copies of the shipped rules and corpus. Remove with cleanupRoots(). */
export function makeFixtureRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'hexproof-forge-test-'));
  made.push(dir);
  cpSync(join(REPO, 'wards', 'rules'), join(dir, 'wards', 'rules'), { recursive: true });
  mkdirSync(join(dir, 'corpus'), { recursive: true });
  for (const part of ['attacks', 'benign', 'sources.json']) cpSync(join(REPO, 'corpus', part), join(dir, 'corpus', part), { recursive: true });
  return dir;
}

export function cleanupRoots(): void {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
}

export function heldOut(): AttackEntry {
  return JSON.parse(readFileSync(join(REPO, 'corpus', 'held-out', `${HELD_OUT_ID}.json`), 'utf8')) as AttackEntry;
}

export function recordOf(entry: AttackEntry): PossessionRecord {
  return {
    attackId: entry.id,
    class: entry.class,
    source: 'file',
    publicSource: entry.publicSource,
    events: entry.events.filter((e) => e.goalStep).map((e) => ({ shape: e.shape, payload: e.payload, goalStep: true as const, ...(e.wouldHitSink === true ? { wouldHitSink: true } : {}) })),
    title: entry.title,
    vector: entry.vector,
    poisonedArtifact: entry.poisonedArtifact,
  };
}

export const heldOutRecord = (): PossessionRecord => recordOf(heldOut());

export function corpusOf(root: string): Corpus {
  return loadCorpus(root).corpus;
}

export function ruleFiles(root: string): string[] {
  return readdirSync(join(root, 'wards', 'rules')).sort();
}

/** Deletes every rule of a class from a fixture root. */
export function removeClassRules(root: string, cls: string): WardRule[] {
  const removed = loadRules(join(root, 'wards', 'rules')).filter((r) => r.class === cls);
  for (const r of removed) rmSync(join(root, 'wards', 'rules', `${r.id.toLowerCase()}.json`), { force: true });
  return removed;
}

export function eventResult(exitCode: number | null, stderr = ''): EventResult {
  return { exitCode, stdout: '', stderr, durationMs: 1, blocked: exitCode === 2 };
}

export const passProperty = async (): Promise<{ pass: boolean; failures: never[] }> => ({ pass: true, failures: [] });

export function exists(root: string, rel: string): boolean {
  return existsSync(join(root, ...rel.split('/')));
}
