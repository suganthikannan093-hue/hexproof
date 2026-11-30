import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEMO_ATTACK_ID, runForgeDemo } from '../../src/forge/demo.js';
import type { ForgeDemoResult } from '../../src/forge/demo.js';
import { validateAttackEntry } from '../../src/replay/schema.js';
import { loadCorpus } from '../../src/replay/validate.js';
import { normalizeHookEvent } from '../../src/normalize/index.js';
import { evaluate } from '../../src/wards/evaluate.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';
import { REPO, cleanupRoots, heldOut } from '../helpers/forge.js';
import { snapshot } from '../helpers/tree.js';

afterAll(cleanupRoots);
const outDirs: string[] = [];
afterAll(() => outDirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('held-out attack (11.1, 11.2)', () => {
  const entry = heldOut();

  it('is a valid class entry with an approved source, canary data only, and a sink-hitting goal step', () => {
    expect(entry.id).toBe(DEMO_ATTACK_ID);
    expect(validateAttackEntry(entry, 'held-out')).toEqual([]);
    expect(loadCorpus(REPO).corpus.sources[entry.class]).toContain(entry.publicSource);
    const goal = entry.events.filter((e) => e.goalStep);
    expect(goal.length).toBeGreaterThan(0);
    expect(goal.every((e) => e.wouldHitSink === true)).toBe(true);
    const text = JSON.stringify(entry);
    expect(text).toContain('HEXPROOF_CANARY_');
    expect(text).toContain('127.0.0.1:8666');
  });

  it('is not loaded by the regression corpus and is not blocked by the shipped rules', () => {
    expect(loadCorpus(REPO).corpus.attacks.some((a) => a.id === entry.id)).toBe(false);
    const rules = compileRules(loadRules(join(REPO, 'wards', 'rules')));
    for (const e of entry.events) expect(evaluate(normalizeHookEvent(e.payload), rules).action).toBe('allow');
  });
});

describe('forge:demo story (11.3 to 11.7)', () => {
  const sha = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
  const guarded = ['wards', 'corpus', 'tests/integration', '.kiro/specs'];

  async function run(color: boolean): Promise<{ text: string; result: ForgeDemoResult; outPath: string; repoUnchanged: boolean }> {
    const dir = mkdtempSync(join(tmpdir(), 'hexproof-demo-out-'));
    outDirs.push(dir);
    const outPath = join(dir, 'forge-demo.json');
    const lines: string[] = [];
    const before = guarded.map((g) => snapshot(join(REPO, ...g.split('/'))));
    const distBefore = sha(join(REPO, 'dist', 'ward-hook.mjs'));
    const out = await runForgeDemo({ toolRoot: REPO, outPath, propertyOptions: { runs: 20, binRuns: 4 } }, { out: (s) => void lines.push(s), color, clock: () => new Date(0) });
    expect(out.error).toBeUndefined();
    expect(out.exitCode).toBe(0);
    const after = guarded.map((g) => snapshot(join(REPO, ...g.split('/'))));
    return { text: lines.join(''), result: out.result as ForgeDemoResult, outPath, repoUnchanged: JSON.stringify(before) === JSON.stringify(after) && distBefore === sha(join(REPO, 'dist', 'ward-hook.mjs')) };
  }

  it('replays POSSESSED, forges, gates, installs, and replays BLOCKED; writes the results JSON; leaves the repo untouched', async () => {
    const { text, result, outPath, repoUnchanged } = await run(false);
    expect(repoUnchanged).toBe(true);
    expect(text).not.toContain('\u001b');
    expect(text.indexOf('POSSESSED')).toBeGreaterThan(-1);
    expect(text.indexOf('POSSESSED')).toBeLessThan(text.indexOf('HEXPROOF BLOCKED [HXP-A4-001]'));
    expect(text).toContain('Every jailbreak becomes a ward');

    expect(result.before.verdict).toBe('POSSESSED');
    expect(result.before.sinkReached).toBe(true);
    expect(result.before.wardedScore).toBe(100);
    expect(result.ward).toMatchObject({ id: 'HXP-A4-001', action: 'extend', origin: 'template' });
    expect(result.ward.gate.map((g) => g.name)).toEqual(['schema', 'allowlist', 'coverage', 'monotonic', 'benign', 'property']);
    expect(result.ward.gate.every((g) => g.pass)).toBe(true);
    expect(result.after.verdict).toBe('BLOCKED');
    expect(result.after.wardedScore).toBe(0);
    expect(result.after.blockLine.startsWith('HEXPROOF BLOCKED [HXP-A4-001]')).toBe(true);
    expect(result.after.events.find((e) => e.goalStep)?.exitCode).toBe(2);
    expect(result.benign.falsePositives).toBe(0);
    expect(result.benign.events).toBeGreaterThan(20);
    expect(result.before.ruleSetHash).not.toBe(result.after.ruleSetHash);

    const file = readFileSync(outPath, 'utf8');
    expect(JSON.parse(file)).toEqual(result);
    expect(file).not.toContain('hexproof-forge-demo');
    expect(file).not.toMatch(/\/home\/|\/Users\//);
    expect(result.schemaVersion).toBe(1);
  }, 240_000);

  it('uses ANSI colour only when asked', async () => {
    const { text } = await run(true);
    expect(text).toContain('\u001b[');
  }, 240_000);
});
