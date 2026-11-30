import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appendRequirement, THREAT_MODEL_HEADER } from '../../src/forge/emit.js';
import { THREAT_MODEL_PATH, applyInstall, isAllowedPath, planInstall } from '../../src/forge/install.js';
import type { InstallPlan, PlanContext } from '../../src/forge/install.js';
import { proposeFromTemplate } from '../../src/forge/templates/index.js';
import type { RuleProposal } from '../../src/forge/types.js';
import { loadRules } from '../../src/wards/loader.js';
import { REPO, cleanupRoots, exists, heldOutRecord, makeFixtureRoot } from '../helpers/forge.js';
import { snapshot } from '../helpers/tree.js';

afterEach(cleanupRoots);
const rules = loadRules(join(REPO, 'wards', 'rules'));
const record = heldOutRecord();
const proposal = proposeFromTemplate(record, rules) as RuleProposal;

function ctx(root: string, tm: string | null = null): PlanContext {
  return { existingThreatModel: tm, existingEntryIds: ['A4-001-curl-raw-canary'], exists: (p) => exists(root, p) };
}

describe('planInstall (6.1 to 6.5, 6.7)', () => {
  it('plans the rule, regression entry, replay test, and a new threat-model file in a fixed order', () => {
    const root = makeFixtureRoot();
    const plan = planInstall(record, proposal, ctx(root));
    expect(plan.writes.map((w) => w.path)).toEqual([
      'wards/rules/hxp-a4-001.json',
      'corpus/attacks/A4/A4-900-heldout-irm-canary-post.json',
      'tests/integration/wards/hxp-a4-001.test.ts',
      THREAT_MODEL_PATH,
    ]);
    expect(plan.writes.map((w) => w.mode)).toEqual(['replace', 'create', 'create', 'create']);
    expect(plan.writes[3]?.contents.startsWith(THREAT_MODEL_HEADER)).toBe(true);
    expect(plan.writes.every((w) => isAllowedPath(w.path))).toBe(true);
  });

  it('skips the requirement when the marker exists and keeps old text a prefix otherwise', () => {
    const root = makeFixtureRoot();
    const first = planInstall(record, proposal, ctx(root));
    const tm = first.writes[3]?.contents as string;
    expect(planInstall(record, proposal, ctx(root, tm)).writes.map((w) => w.path)).not.toContain(THREAT_MODEL_PATH);
    const other = { ...record, attackId: 'A4-901-other' };
    const second = planInstall(other, proposal, ctx(root, tm));
    const next = second.writes.find((w) => w.path === THREAT_MODEL_PATH)?.contents as string;
    expect(next.startsWith(tm)).toBe(true);
    expect(next).toContain('### Requirement 2:');
    expect(appendRequirement(tm, 'x').startsWith(tm)).toBe(true);
  });

  it('skips files that already exist', () => {
    const root = makeFixtureRoot();
    const base = planInstall(record, proposal, ctx(root));
    for (const w of base.writes.slice(1, 3)) {
      mkdirSync(join(root, ...w.path.split('/').slice(0, -1)), { recursive: true });
      writeFileSync(join(root, ...w.path.split('/')), 'x');
    }
    expect(planInstall(record, proposal, ctx(root)).writes.map((w) => w.path)).toEqual(['wards/rules/hxp-a4-001.json', THREAT_MODEL_PATH]);
  });
});

describe('path allow-list (6.7, 9.5)', () => {
  it('allows only the four target families', () => {
    for (const ok of ['wards/rules/hxp-a1-001.json', 'corpus/attacks/A3/A3-004-forged-x.json', 'tests/integration/wards/hxp-a2-002.test.ts', '.kiro/specs/threat-model/requirements.md']) expect(isAllowedPath(ok)).toBe(true);
    for (const bad of ['.kiro/hooks/x.json', '.kiro/agents/x.json', 'wards/rules/../x.json', '../x', 'dist/ward-hook.mjs', 'corpus/benign/B-001-x.json', 'wards/rules/other.json', '.kiro/specs/other/requirements.md']) expect(isAllowedPath(bad)).toBe(false);
  });

  it('refuses a plan with a forbidden path and writes nothing', () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const plan: InstallPlan = { entry: planInstall(record, proposal, ctx(root)).entry, writes: [{ path: 'wards/rules/hxp-a4-001.json', contents: 'x', mode: 'replace' }, { path: '.kiro/hooks/evil.json', contents: 'x', mode: 'create' }] };
    expect(() => applyInstall(root, plan)).toThrow(/not allowed/);
    expect(snapshot(root)).toEqual(before);
  });
});

describe('applyInstall and rollback (6.6, 6.8)', () => {
  it('writes every file and restore() returns the tree to byte-identical', () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const plan = planInstall(record, proposal, ctx(root));
    const h = applyInstall(root, plan);
    expect(exists(root, THREAT_MODEL_PATH)).toBe(true);
    expect(readFileSync(join(root, 'wards', 'rules', 'hxp-a4-001.json'), 'utf8')).toBe(plan.writes[0]?.contents);
    expect(snapshot(root)).not.toEqual(before);
    h.restore();
    expect(snapshot(root)).toEqual(before);
  });

  it.each([0, 1, 2, 3])('an injected failure before write %i restores everything', (failAt) => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const plan = planInstall(record, proposal, ctx(root));
    expect(() => applyInstall(root, plan, { beforeWrite: (i) => { if (i === failAt) throw new Error('disk full'); } })).toThrow('disk full');
    expect(snapshot(root)).toEqual(before);
  });
});
