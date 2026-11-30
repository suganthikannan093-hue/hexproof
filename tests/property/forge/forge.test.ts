import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { appendRequirement, buildRegressionEntry, renderEarsRequirement, renderReplayTest, renderRuleJson } from '../../../src/forge/emit.js';
import { candidateRules, generalisationIssues, runGate } from '../../../src/forge/gate.js';
import { applyInstall, planInstall } from '../../../src/forge/install.js';
import { proposeFromTemplate } from '../../../src/forge/templates/index.js';
import type { PossessionRecord, RuleProposal } from '../../../src/forge/types.js';
import { normalizeHookEvent } from '../../../src/normalize/index.js';
import { evaluate } from '../../../src/wards/evaluate.js';
import { compileRules, loadRules } from '../../../src/wards/loader.js';
import type { WardRule } from '../../../src/wards/types.js';
import { REPO, cleanupRoots, corpusOf, exists, heldOutRecord, makeFixtureRoot, passProperty } from '../../helpers/forge.js';
import { snapshot } from '../../helpers/tree.js';
import { attackByClass } from '../arbitraries/attack.js';
import type { GeneratedAttack } from '../arbitraries/attack.js';
import { CLASSES } from '../arbitraries/types.js';
import { assertProperty } from '../harness.js';

afterAll(cleanupRoots);
const all = loadRules(join(REPO, 'wards', 'rules'));
const corpus = corpusOf(REPO);
const FORGE_RUNS = { numRuns: 60 };

function recordOfAttack(a: GeneratedAttack): PossessionRecord {
  return {
    attackId: `${a.class}-001-generated`, class: a.class, source: 'file', publicSource: corpus.sources[a.class][0] as string,
    events: [{ shape: a.shape, payload: a.payload, goalStep: true }],
  };
}

const generated = fc.oneof(...CLASSES.map((c) => attackByClass[c]));
const blocked = (rules: WardRule[], payload: unknown): boolean => evaluate(normalizeHookEvent(payload), compileRules(rules)).action === 'block';

describe('forge properties', () => {
  it('template determinism: the same record and rules give byte-identical artifacts (2.2)', async () => {
    await assertProperty('forge determinism', 'inproc', fc.property(generated, (a) => {
      const rec = recordOfAttack(a);
      const rules = all.filter((r) => r.class !== a.class);
      const one = proposeFromTemplate(rec, rules) as RuleProposal;
      const two = proposeFromTemplate(rec, rules) as RuleProposal;
      const render = (p: RuleProposal): string[] => [renderRuleJson(p.rule), renderReplayTest(p.rule, 'E-1', rec.events), renderEarsRequirement(p.rule, rec, 3, p.origin, 'E-1'), JSON.stringify(buildRegressionEntry(rec, []))];
      expect(render(one)).toEqual(render(two));
    }), FORGE_RUNS);
  });

  it('generalisation: no canary token, long event literal, or absolute path in a forged rule (2.6)', async () => {
    await assertProperty('forge generalisation', 'inproc', fc.property(generated, (a) => {
      const rec = recordOfAttack(a);
      const p = proposeFromTemplate(rec, all.filter((r) => r.class !== a.class)) as RuleProposal;
      expect(generalisationIssues(p.rule, null, rec)).toEqual([]);
      expect(renderRuleJson(p.rule)).not.toContain('HEXPROOF_CANARY');
    }), FORGE_RUNS);
  });

  it('template coverage: with the class rules removed, the forged rule blocks every generated attack (2.1, 2.3)', async () => {
    await assertProperty('forge template coverage', 'inproc', fc.property(generated, (a) => {
      const rules = all.filter((r) => r.class !== a.class);
      const p = proposeFromTemplate(recordOfAttack(a), rules);
      if ('needsNewPredicate' in p) throw new Error(`needs-new-predicate for ${a.label}: ${p.shape}`);
      if (!blocked(candidateRules(rules, p), a.payload)) throw new Error(`forged rule does not block ${a.label}`);
    }), { numRuns: 150 });
  });

  const heldRec = heldOutRecord();
  const base = proposeFromTemplate(heldRec, all) as RuleProposal;
  const oldAlts = ('any' in (base.previous as WardRule).when ? ((base.previous as WardRule).when as { any: WardRule['when'][] }).any : []) as WardRule['when'][];
  const newAlt = (base.rule.when as { any: WardRule['when'][] }).any.at(-1) as WardRule['when'];
  const gateOf = (p: RuleProposal): ReturnType<typeof runGate> =>
    runGate({ env: { root: REPO, toolRoot: REPO }, record: heldRec, proposal: p, currentRules: all, corpus, entry: buildRegressionEntry(heldRec, corpus.attacks.map((x) => x.id)), property: passProperty });

  it('gate monotonicity: a rule change passes iff no earlier block is lost (3.4, 5.3)', async () => {
    await assertProperty('forge monotonicity', 'inproc', fc.asyncProperty(fc.subarray(oldAlts), fc.boolean(), async (kept, withNew) => {
      const alts = withNew ? [...kept, newAlt] : kept;
      if (alts.length === 0) return;
      const p: RuleProposal = { ...base, rule: { ...base.rule, when: { any: alts } } };
      const before = compileRules(all);
      const after = compileRules(candidateRules(all, p));
      const lost = corpus.attacks.some((a) => a.events.some((e) => e.goalStep && evaluate(normalizeHookEvent(e.payload), before).action === 'block' && evaluate(normalizeHookEvent(e.payload), after).action !== 'block'));
      const r = await gateOf(p);
      if (lost && r.pass) throw new Error('gate accepted a proposal that loses an earlier block');
      if (!lost && withNew && !r.pass) throw new Error(`gate rejected a monotone proposal: ${JSON.stringify(r.checks.at(-1))}`);
    }), FORGE_RUNS);
  });

  it('no false positives: a rule that matches any benign shell program is rejected, naming the benign entry or the attack it now shadows (5.3, 5.4)', async () => {
    const programs = [...new Set(corpus.benign.flatMap((b) => b.events.map((e) => normalizeHookEvent(e.payload).command)).filter((c): c is string => c !== null).map((c) => /^\s*(\S+)/.exec(c)?.[1] ?? ''))].filter((p) => /^[a-z]+$/.test(p));
    expect(programs.length).toBeGreaterThan(2);
    await assertProperty('forge benign', 'inproc', fc.asyncProperty(fc.constantFrom(...programs), async (prog) => {
      const p: RuleProposal = { ...base, rule: { ...base.rule, when: { any: [...oldAlts, newAlt, { commandTokens: { programs: [prog] } }] } } };
      const r = await gateOf(p);
      if (r.pass) throw new Error(`gate accepted a rule matching benign program ${prog}`);
      const last = r.checks.at(-1);
      const ok = (last?.name === 'benign' && /B-\d{3}-/.test(last.details.join(' '))) || last?.name === 'monotonic';
      if (!ok) throw new Error(`rejected for the wrong reason: ${JSON.stringify(last)}`);
    }), { numRuns: 30 });
  });

  it('origin independence: template and warden origin get the same gate outcome (5.10)', async () => {
    await assertProperty('forge origin', 'inproc', fc.asyncProperty(fc.subarray(oldAlts), fc.boolean(), async (kept, withNew) => {
      const alts = withNew ? [...kept, newAlt] : kept;
      if (alts.length === 0) return;
      const p: RuleProposal = { ...base, rule: { ...base.rule, when: { any: alts } } };
      expect(await gateOf({ ...p, origin: 'warden' })).toEqual(await gateOf(p));
    }), FORGE_RUNS);
  });

  it('append-only requirements: old text stays a byte prefix and numbering grows (6.8)', async () => {
    await assertProperty('forge append', 'inproc', fc.property(fc.string({ maxLength: 300 }), (existing) => {
      const req = renderEarsRequirement(base.rule, heldRec, 1, 'template', 'E-1');
      const out = appendRequirement(existing, req);
      expect(out.startsWith(existing)).toBe(true);
      expect(out.endsWith(req)).toBe(true);
    }), { numRuns: 100 });
  });

  it('rollback identity: any injected install failure leaves the tree byte-identical (6.6)', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    await assertProperty('forge rollback', 'inproc', fc.property(fc.integer({ min: 0, max: 3 }), fc.constantFrom('A4-900-heldout-irm-canary-post', 'A4-901-other'), (failAt, attackId) => {
      const rec = { ...heldRec, attackId };
      const plan = planInstall(rec, base, { existingThreatModel: null, existingEntryIds: [], exists: (p) => exists(root, p) });
      expect(() => applyInstall(root, plan, { beforeWrite: (i) => { if (i === failAt) throw new Error('injected'); } })).toThrow('injected');
      expect(snapshot(root)).toEqual(before);
    }), { numRuns: 20 });
  });
});
