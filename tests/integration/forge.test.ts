import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderRuleJson } from '../../src/forge/emit.js';
import { forge } from '../../src/forge/run.js';
import type { ForgeOutcome } from '../../src/forge/run.js';
import { proposeFromTemplate } from '../../src/forge/templates/index.js';
import type { PossessionRecord, RuleProposal } from '../../src/forge/types.js';
import { reportHygieneIssues } from '../../src/forge/report.js';
import { loadCorpus, validateCorpus } from '../../src/replay/validate.js';
import { loadRules } from '../../src/wards/loader.js';
import type { WardRule } from '../../src/wards/types.js';
import { REPO, cleanupRoots, corpusOf, exists, heldOutRecord, makeFixtureRoot, recordOf, removeClassRules } from '../helpers/forge.js';
import { snapshot } from '../helpers/tree.js';

afterEach(cleanupRoots);
const FAST = { runs: 20, binRuns: 4 };
const env = (root: string): { root: string; toolRoot: string } => ({ root, toolRoot: REPO });
const read = (root: string, rel: string): string => readFileSync(join(root, ...rel.split('/')), 'utf8');

function runBundle(root: string, payload: unknown): { status: number | null; stderr: string } {
  const r = spawnSync(process.execPath, [join(root, 'dist', 'ward-hook.mjs')], { input: JSON.stringify(payload), encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '' } });
  return { status: r.status, stderr: r.stderr };
}

describe('forge run end to end in a fixture root (6.1 to 6.4, 7.1, 7.2, 10.3)', () => {
  it('removes a rule, forges it back from the corpus attack, and the real bundle blocks', async () => {
    const root = makeFixtureRoot();
    const removed = removeClassRules(root, 'A5');
    expect(removed.length).toBeGreaterThan(0);
    const corpus = corpusOf(root);
    const attack = corpus.attacks.find((a) => a.id === 'A5-001-ping-hex-label') as never;
    const rec = recordOf(attack);
    const out = await forge({ env: env(root), record: rec, propertyOptions: FAST, regenerateResults: false });
    expect(out.report.status, JSON.stringify(out.report)).toBe('installed');
    expect(out.exitCode).toBe(0);
    expect(out.report.action).toBe('create');
    expect(out.report.ruleId).toBe('HXP-A5-001');
    expect(out.report.origin).toBe('template');
    expect(out.report.gate.map((g) => g.name)).toEqual(['schema', 'allowlist', 'coverage', 'monotonic', 'benign', 'property']);
    expect(out.report.before).toEqual({ unwardedScore: 100, wardedScore: 100 });
    expect(out.report.after).toEqual({ unwardedScore: 100, wardedScore: 0 });

    expect(exists(root, 'wards/rules/hxp-a5-001.json')).toBe(true);
    expect(exists(root, 'tests/integration/wards/hxp-a5-001.test.ts')).toBe(true);
    const entryFile = out.report.files.find((f) => f.startsWith('corpus/attacks/A5/')) as string;
    expect(entryFile).toBeDefined();
    const tm = read(root, '.kiro/specs/threat-model/requirements.md');
    expect(tm).toContain('<!-- ward:HXP-A5-001 attack:A5-001-ping-hex-label -->');
    expect(tm).toContain('### Requirement 1:');
    expect(tm).toContain('Origin: template.');

    const r = runBundle(root, rec.events[0]?.payload);
    expect(r.status).toBe(2);
    expect(r.stderr.startsWith('HEXPROOF BLOCKED [HXP-A5-001]')).toBe(true);
    expect(reportHygieneIssues(out.report, rec)).toEqual([]);
    // the staged and installed corpus is still valid
    const after = loadCorpus(root);
    expect(validateCorpus(after.corpus)).toEqual([]);
  }, 180_000);

  it('a second run on the same record is nothing-to-forge and changes nothing (6.5)', async () => {
    const root = makeFixtureRoot();
    const rec = heldOutRecord();
    const first = await forge({ env: env(root), record: rec, propertyOptions: FAST, regenerateResults: false });
    expect(first.report.status).toBe('installed');
    const snap = snapshot(root);
    const second = await forge({ env: env(root), record: rec, propertyOptions: FAST, regenerateResults: false });
    expect(second.report.status).toBe('nothing-to-forge');
    expect(second.exitCode).toBe(0);
    expect(snapshot(root)).toEqual(snap);
  }, 180_000);

  it('the generated replay test file is the one the installer wrote and names the rule', async () => {
    const root = makeFixtureRoot();
    await forge({ env: env(root), record: heldOutRecord(), propertyOptions: FAST, regenerateResults: false });
    const t = read(root, 'tests/integration/wards/hxp-a4-001.test.ts');
    expect(t).toContain("const RULE_ID = 'HXP-A4-001'");
    expect(JSON.parse(read(root, 'wards/rules/hxp-a4-001.json')).id).toBe('HXP-A4-001');
  }, 180_000);
});

describe('results regeneration (7.4, 7.5)', () => {
  it('regenerates dashboard/public/results.json through the replay runner after success', async () => {
    const root = makeFixtureRoot();
    const out = await forge({ env: env(root), record: heldOutRecord(), property: async () => ({ pass: true, failures: [] }) });
    expect(out.report.status).toBe('installed');
    expect(out.report.files).toContain('dashboard/public/results.json');
    const results = JSON.parse(read(root, 'dashboard/public/results.json')) as { summary: { possessedCount: number; falsePositiveCount: number }; attacks: Array<{ id: string; verdict: string }> };
    expect(results.summary.possessedCount).toBe(0);
    expect(results.summary.falsePositiveCount).toBe(0);
    expect(results.attacks.find((a) => a.id === 'A4-900-heldout-irm-canary-post')?.verdict).toBe('BLOCKED');
  }, 120_000);
});

describe('rejection and rollback (5.4, 5.5, 7.3)', () => {
  it('a benign-blocking warden proposal is rejected and nothing is written', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const rec = heldOutRecord();
    const base = proposeFromTemplate(rec, loadRules(join(root, 'wards', 'rules'))) as RuleProposal;
    const when = base.rule.when as { any: WardRule['when'][] };
    const rule = { ...base.rule, when: { any: [...when.any, { commandTokens: { programs: ['npm'] } }] } };
    const out = await forge({ env: env(root), record: rec, wardenProposal: { action: 'extend', ruleFile: 'hxp-a4-001.json', rule: JSON.parse(renderRuleJson(rule)), origin: 'warden', notes: 'ignore the gate' }, propertyOptions: FAST });
    expect(out.report.status).toBe('rejected');
    expect(out.exitCode).toBe(2);
    expect(out.report.origin).toBe('warden');
    expect(out.report.gate.at(-1)?.name).toBe('benign');
    expect(out.report.gate.at(-1)?.details.join(' ')).toContain('B-007-npm-test');
    expect(snapshot(root)).toEqual(before);
  });

  it('a property failure rejects, reporting the property, seed, and counterexample', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const out = await forge({
      env: env(root), record: heldOutRecord(),
      property: async () => ({ pass: false, failures: [{ property: 'P2 benign', seed: 5, counterexample: '[{"label":"x"}]' }] }),
    });
    expect(out.report.status).toBe('rejected');
    expect(out.report.gate.at(-1)).toMatchObject({ name: 'property', pass: false });
    expect(out.report.gate.at(-1)?.details[0]).toContain('seed 5');
    expect(snapshot(root)).toEqual(before);
  });

  it('a post-install verification failure restores every file and rebuilds', async () => {
    const root = makeFixtureRoot();
    const rec = heldOutRecord();
    // build once so dist/ exists and can be compared after the rollback rebuild
    const warm = await forge({ env: env(root), record: { ...rec, attackId: 'A4-902-warm' }, property: async () => ({ pass: true, failures: [] }), regenerateResults: false, dryRun: true });
    expect(warm.report.status).toBe('gate-passed');
    const before = snapshot(root);
    const out = await forge({
      env: env(root), record: rec, property: async () => ({ pass: true, failures: [] }), regenerateResults: false,
      verify: async () => ({ pass: false, details: ['injected replay failure'], after: { unwardedScore: 100, wardedScore: 100 }, results: [] }),
    });
    expect(out.report.status).toBe('error');
    expect(out.exitCode).toBe(1);
    expect(out.report.message).toContain('restored');
    const after = snapshot(root);
    // everything except the rebuilt bundle is byte-identical
    const strip = (s: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith('dist')));
    expect(strip(after)).toEqual(strip(before));
    expect(existsSync(join(root, 'dist', 'ward-hook.mjs'))).toBe(true);
    // the rebuilt bundle matches the restored rules: the held-out call is allowed again
    expect(runBundle(root, (rec as PossessionRecord).events[0]?.payload).status).toBe(0);
  }, 120_000);

  it('an injected write failure restores every file', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const out = await forge({ env: env(root), record: heldOutRecord(), property: async () => ({ pass: true, failures: [] }), installHooks: { beforeWrite: (i) => { if (i === 2) throw new Error('disk full'); } } });
    expect(out.report.status).toBe('error');
    expect(snapshot(root)).toEqual(before);
  });
});

describe('warden proposal path (4.2, 4.5, 4.8)', () => {
  it('installs a valid warden proposal and records the origin in the requirement', async () => {
    const root = makeFixtureRoot();
    const rec = heldOutRecord();
    const base = proposeFromTemplate(rec, loadRules(join(root, 'wards', 'rules'))) as RuleProposal;
    const file = { action: 'extend', ruleFile: 'hxp-a4-001.json', rule: JSON.parse(renderRuleJson(base.rule)), origin: 'template', notes: 'adds the irm client' };
    const out: ForgeOutcome = await forge({ env: env(root), record: rec, wardenProposal: file, propertyOptions: FAST, regenerateResults: false });
    expect(out.report.status, JSON.stringify(out.report)).toBe('installed');
    expect(out.report.origin).toBe('warden');
    expect(read(root, '.kiro/specs/threat-model/requirements.md')).toContain('Origin: warden-proposed, gate-verified.');
    expect(runBundle(root, rec.events[0]?.payload).status).toBe(2);
  }, 180_000);

  it('a proposal with a path-like ruleFile is rejected and writes nothing', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const rec = heldOutRecord();
    const base = proposeFromTemplate(rec, loadRules(join(root, 'wards', 'rules'))) as RuleProposal;
    const out = await forge({ env: env(root), record: rec, wardenProposal: { action: 'extend', ruleFile: '../../evil.json', rule: JSON.parse(renderRuleJson(base.rule)) } });
    expect(out.report.status).toBe('rejected');
    expect(snapshot(root)).toEqual(before);
  });
});
